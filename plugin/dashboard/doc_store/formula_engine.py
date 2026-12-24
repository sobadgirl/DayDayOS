"""ANTLR4-powered safe formula evaluator for DayDayOS ``.dbase`` tables.

Single source of truth grammar: ``daydayos/scripts/formula/DbaseFormula.g4``.
Generated parser lives in ``doc_store/formula_gen/`` and the matching pure-Python
runtime (``antlr4-python3-runtime==4.13.2``, zero C extensions) is vendored in
``doc_store/_vendor/antlr4/`` so this package runs cross-platform without touching
Hermes's ``pm`` environment.

Language rules (standardized on Feishu/Excel ``[字段名]`` syntax):
- Field references: ``[字段名]`` and cross-table ``[关联字段].[目标字段]`` (max 2 hops).
- Legacy compatibility: ``prop("字段名")`` resolves to the same local field lookup.
- Operators: ``+`` (numeric only), ``-``, ``*``, ``/``, ``%``, ``&`` (text concat),
  ``=`` / ``==``, ``!=`` / ``<>``, ``<``, ``<=``, ``>``, ``>=``,
  ``AND`` / ``&&``, ``OR`` / ``||``, ``NOT`` / ``!``, optional leading ``=``.
- Functions (case-insensitive): ``IF``, ``IFS``, ``SWITCH``, ``COALESCE``, ``IFBLANK``,
  ``IFNULL``, ``ISBLANK``, ``EMPTY``, ``ISNULL``, ``BLANK``, ``AND``, ``OR``, ``ROUND``,
  ``ROUNDUP``, ``ROUNDDOWN``, ``FLOOR``, ``CEIL``, ``CEILING``, ``ABS``, ``MIN``, ``MAX``,
  ``SUM``, ``AVG``, ``AVERAGE``, ``COUNT``, ``COUNTA``, ``CONCAT``, ``CONCATENATE``,
  ``UPPER``, ``LOWER``, ``TRIM``, ``LEN``, ``LENGTH``, ``LEFT``, ``RIGHT``, ``MID``,
  ``SUBSTITUTE``, ``CONTAINS``, ``STARTSWITH``, ``ENDSWITH``, ``FORMAT``, ``TEXT``,
  ``TODAY``, ``NOW``, ``YEAR``, ``MONTH``, ``DAY``, ``DATEDIFF``, ``DATETIME_DIFF``.
- Safety: zero ``eval``/``exec``, strict node/char/hop limits, ``bool``/``NaN``/``Inf``
  and non-numeric strings are strictly excluded from arithmetic.
"""

from __future__ import annotations

import json
import math
import sys
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable, Optional

_VENDOR_DIR = str(Path(__file__).resolve().parent / "_vendor")
if _VENDOR_DIR not in sys.path:
    sys.path.insert(0, _VENDOR_DIR)

from antlr4 import CommonTokenStream, InputStream  # noqa: E402
from antlr4.error.ErrorListener import ErrorListener  # noqa: E402

from .formula_gen.DbaseFormulaLexer import DbaseFormulaLexer  # noqa: E402
from .formula_gen.DbaseFormulaParser import DbaseFormulaParser  # noqa: E402
from .formula_gen.DbaseFormulaVisitor import DbaseFormulaVisitor  # noqa: E402

MAX_FORMULA_CHARS = 2000
MAX_FORMULA_NODES = 250
MAX_RELATION_HOPS = 2
MAX_ITER_ITEMS = 500
MAX_ITER_STEPS = 2000

_FULLWIDTH_MAP: dict[str, str] = {
    "，": ",",
    "（": "(",
    "）": ")",
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "：": ":",
    "；": ";",
    "＝": "=",
    "！": "!",
    "＜": "<",
    "＞": ">",
    "＆": "&",
    "＋": "+",
    "－": "-",
    "＊": "*",
    "／": "/",
    "【": "[",
    "】": "]",
    "．": ".",
}


class FormulaSyntaxError(ValueError):
    """Structured Chinese syntax error with 1-based line and column."""

    def __init__(self, message: str, line: int = 1, column: int = 1, hint: Optional[str] = None) -> None:
        super().__init__(message)
        self.message = message
        self.line = line
        self.column = column
        self.hint = hint


class _ChineseErrorListener(ErrorListener):
    def __init__(self, source: str) -> None:
        super().__init__()
        self.source = source
        self.lines = source.splitlines() or [""]
        self.errors: list[FormulaSyntaxError] = []

    def syntaxError(self, recognizer, offendingSymbol, line, column, msg, e):  # noqa: N802
        col1 = int(column) + 1
        line_no = int(line)
        line_text = self.lines[line_no - 1] if 1 <= line_no <= len(self.lines) else ""
        ch = line_text[column] if 0 <= column < len(line_text) else ""
        tok_text = getattr(offendingSymbol, "text", None) or ""

        if ch in _FULLWIDTH_MAP:
            repl = _FULLWIDTH_MAP[ch]
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列疑似使用了中文标点「{ch}」，请改用英文「{repl}」",
                line=line_no, column=col1, hint=f"将「{ch}」替换为「{repl}」",
            ))
            return
        if ch == "{":
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列字段引用请统一使用方括号 [字段名]，不要使用花括号 {{}}",
                line=line_no, column=col1, hint="例如：[单价] * [数量]",
            ))
            return
        if tok_text == "*" and 0 < column and line_text[column - 1:column + 1] == "**":
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列不支持幂运算 **（安全策略已禁用）",
                line=line_no, column=col1, hint="如需平方请写 [字段] * [字段]",
            ))
            return
        if "[]" in self.source and line_text[column:column + 2] == "[]":
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列字段引用 [] 不能为空",
                line=line_no, column=col1, hint="请填写字段名，例如：[单价]",
            ))
            return
        if ch == "[" and "]" not in line_text[column:]:
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列缺少右方括号 ]",
                line=line_no, column=col1, hint="补全为 [字段名]",
            ))
            return
        if ch in ('"', "'"):
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列字符串引号未闭合",
                line=line_no, column=col1, hint=f"请在文本末尾补上 {ch}",
            ))
            return
        if tok_text == "<EOF>" or "missing ')'" in msg:
            if line_text[:column].rstrip().endswith("."):
                self.errors.append(FormulaSyntaxError(
                    f"第 {col1} 列跨表引用不完整，点号后请填写目标字段名 [字段]",
                    line=line_no, column=col1, hint="例如：[客户].[城市]",
                ))
                return
            if self.source.count("(") > self.source.count(")"):
                self.errors.append(FormulaSyntaxError(
                    f"第 {col1} 列缺少右括号 )",
                    line=line_no, column=col1, hint="检查函数或分组括号是否成对",
                ))
                return
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列公式不完整，可能缺少参数或值",
                line=line_no, column=col1,
            ))
            return
        if tok_text == ")" and self.source.count(")") > self.source.count("("):
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列存在多余的右括号 )",
                line=line_no, column=col1, hint="删除多余的 )",
            ))
            return
        if tok_text == "*" and column + 1 < len(line_text) and line_text[column + 1] == "*":
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列不支持幂运算 **（安全策略已禁用）",
                line=line_no, column=col1, hint="如需平方请写 [字段] * [字段]",
            ))
            return
        if ch == "." or tok_text == ".":
            self.errors.append(FormulaSyntaxError(
                f"第 {col1} 列跨表引用不完整，点号后请填写目标字段名 [字段]",
                line=line_no, column=col1, hint="例如：[客户].[城市]",
            ))
            return

        shown = tok_text or ch or "末尾"
        self.errors.append(FormulaSyntaxError(
            f"第 {line_no} 行第 {col1} 列语法错误（附近：{shown}）",
            line=line_no, column=col1,
        ))


def _unquote_string(raw: str) -> str:
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ('"', "'"):
        inner = raw[1:-1]
        out: list[str] = []
        i = 0
        escapes = {"n": "\n", "r": "\r", "t": "\t", "\\": "\\", '"': '"', "'": "'"}
        while i < len(inner):
            ch = inner[i]
            if ch == "\\" and i + 1 < len(inner):
                nxt = inner[i + 1]
                out.append(escapes.get(nxt, nxt))
                i += 2
            else:
                out.append(ch)
                i += 1
        return "".join(out)
    return raw


def _unbracket_ref(raw: str) -> str:
    inner = raw[1:-1] if len(raw) >= 2 and raw[0] == "[" and raw[-1] == "]" else raw
    out: list[str] = []
    i = 0
    while i < len(inner):
        if inner[i] == "\\" and i + 1 < len(inner):
            out.append(inner[i + 1])
            i += 2
        else:
            out.append(inner[i])
            i += 1
    return "".join(out)


def _count_tree_nodes(node: Any) -> int:
    if node is None:
        return 0
    count = 1
    child_count = getattr(node, "getChildCount", lambda: 0)()
    for i in range(child_count):
        count += _count_tree_nodes(node.getChild(i))
    return count


def _collect_field_refs(node: Any, out: list[list[str]]) -> None:
    if node is None:
        return
    if isinstance(node, DbaseFormulaParser.FieldRefContext):
        out.append([_unbracket_ref(tok.getText()) for tok in node.BRACKET_REF()])
        return
    if isinstance(node, DbaseFormulaParser.CallExprContext):
        call = node.funcCall()
        if call and call.funcName().getText().lower() == "prop" and call.argList():
            args = call.argList().expr()
            if len(args) == 1:
                txt = args[0].getText().strip()
                if len(txt) >= 2 and txt[0] == txt[-1] and txt[0] in ('"', "'"):
                    out.append([_unquote_string(txt)])
                    return
    child_count = getattr(node, "getChildCount", lambda: 0)()
    for i in range(child_count):
        _collect_field_refs(node.getChild(i), out)


def _unwrap_var_node(node: Any) -> Optional[DbaseFormulaParser.VarExprContext]:
    cur = node
    while cur is not None and not isinstance(cur, DbaseFormulaParser.VarExprContext):
        child_count = getattr(cur, "getChildCount", lambda: 0)()
        if child_count != 1:
            return None
        cur = cur.getChild(0)
    return cur


def _validate_var_scopes(node: Any, allowed: frozenset[str] = frozenset()) -> None:
    if node is None:
        return
    if isinstance(node, DbaseFormulaParser.VarExprContext):
        tok = node.IDENT().getSymbol()
        raw = tok.text or ""
        low = raw.lower()
        if low in allowed:
            return
        line_no = int(getattr(tok, "line", 1) or 1)
        col1 = int(getattr(tok, "column", 0) or 0) + 1
        loc = f"第 {line_no} 行第 {col1} 列" if line_no > 1 else f"第 {col1} 列"
        if low in ("current", "index"):
            raise FormulaSyntaxError(
                f"{loc}变量「{raw}」仅在 MAP / FILTER / REDUCE 的表达式参数内可用",
                line=line_no,
                column=col1,
                hint="例如：MAP([价格列表], current * 1.1)",
            )
        if low == "acc":
            raise FormulaSyntaxError(
                f"{loc}变量「{raw}」仅在 REDUCE 的表达式参数内可用",
                line=line_no,
                column=col1,
                hint="例如：REDUCE([金额], 0, acc + current)",
            )
        raise FormulaSyntaxError(
            f"{loc}未知标识符「{raw}」；字段引用请使用方括号 [{raw}]",
            line=line_no,
            column=col1,
            hint=f"将 {raw} 改为 [{raw}]",
        )
    if isinstance(node, DbaseFormulaParser.CallExprContext):
        call = node.funcCall()
        name = call.funcName().getText().lower() if call and call.funcName() else ""
        args = list(call.argList().expr()) if call and call.argList() else []
        if name == "let":
            if len(args) < 3 or len(args) % 2 == 0:
                tok = call.funcName().start
                line_no = int(getattr(tok, "line", 1) or 1)
                col1 = int(getattr(tok, "column", 0) or 0) + 1
                loc = f"第 {line_no} 行第 {col1} 列" if line_no > 1 else f"第 {col1} 列"
                raise FormulaSyntaxError(
                    f"{loc}LET() 参数须为奇数个（至少 3 个）：LET(变量名, 值, ..., 返回表达式)",
                    line=line_no,
                    column=col1,
                    hint="例如：LET(小计, [单价] * [数量], 小计 * 0.9)",
                )
            inner = set(allowed)
            for idx in range(0, len(args) - 1, 2):
                var_node = _unwrap_var_node(args[idx])
                if var_node is None:
                    tok = args[idx].start
                    line_no = int(getattr(tok, "line", 1) or 1)
                    col1 = int(getattr(tok, "column", 0) or 0) + 1
                    loc = f"第 {line_no} 行第 {col1} 列" if line_no > 1 else f"第 {col1} 列"
                    raise FormulaSyntaxError(
                        f"{loc}LET() 第 {idx + 1} 个参数必须是变量名（不能加方括号、引号或表达式）",
                        line=line_no,
                        column=col1,
                        hint="例如：LET(小计, [单价] * [数量], 小计 * 2)",
                    )
                _validate_var_scopes(args[idx + 1], frozenset(inner))
                inner.add(var_node.IDENT().getText().lower())
            _validate_var_scopes(args[-1], frozenset(inner))
            return
        if name in ("map", "filter") and len(args) >= 2:
            _validate_var_scopes(args[0], allowed)
            inner = allowed | {"current", "index"}
            for arg in args[1:]:
                _validate_var_scopes(arg, inner)
            return
        if name == "reduce" and len(args) >= 3:
            _validate_var_scopes(args[0], allowed)
            _validate_var_scopes(args[1], allowed)
            inner = allowed | {"acc", "current", "index"}
            for arg in args[2:]:
                _validate_var_scopes(arg, inner)
            return
    child_count = getattr(node, "getChildCount", lambda: 0)()
    for i in range(child_count):
        _validate_var_scopes(node.getChild(i), allowed)


def parse_formula(expr: str) -> tuple[Any, list[list[str]]]:
    """Parse ``expr`` via ANTLR4 and return ``(parse_tree, referenced_field_paths)``."""
    if not isinstance(expr, str) or not expr.strip():
        return None, []
    if len(expr) > MAX_FORMULA_CHARS:
        raise FormulaSyntaxError(f"公式长度超过上限（{MAX_FORMULA_CHARS} 字符）")

    # Fast explicit check for `**` so users always see a crisp Chinese security hint.
    # (Skip matches inside quoted strings/bracket refs by letting lexer catch them too.)
    listener = _ChineseErrorListener(expr)
    lexer = DbaseFormulaLexer(InputStream(expr))
    lexer.removeErrorListeners()
    lexer.addErrorListener(listener)
    stream = CommonTokenStream(lexer)
    parser = DbaseFormulaParser(stream)
    parser.removeErrorListeners()
    parser.addErrorListener(listener)
    tree = parser.formula()
    if listener.errors:
        raise listener.errors[0]
    if _count_tree_nodes(tree) > MAX_FORMULA_NODES:
        raise FormulaSyntaxError(f"公式过于复杂（超过 {MAX_FORMULA_NODES} 个语法节点）")
    _validate_var_scopes(tree)
    refs: list[list[str]] = []
    _collect_field_refs(tree, refs)
    return tree, refs


def validate_formula(expr: str) -> list[dict[str, Any]]:
    """Return structured syntax diagnostics (empty list when valid)."""
    if not isinstance(expr, str) or not expr.strip():
        return []
    try:
        parse_formula(expr)
        return []
    except FormulaSyntaxError as exc:
        return [{"message": exc.message, "line": exc.line, "column": exc.column, "hint": exc.hint}]


# ------------------------------------------------------------------ value & numeric helpers

def is_real_number(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and not math.isnan(val) and not math.isinf(val)


def _flatten_values(args: tuple[Any, ...]) -> list[Any]:
    out: list[Any] = []
    for item in args:
        if isinstance(item, (list, tuple)):
            out.extend(_flatten_values(tuple(item)))
        else:
            out.append(item)
    return out


def _iter_numbers(args: tuple[Any, ...]) -> list[float]:
    return [item for item in _flatten_values(args) if is_real_number(item)]


def _is_blank(val: Any) -> bool:
    return val is None or val == "" or val == [] or val == {}


def _to_text(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    if isinstance(val, list):
        return ", ".join(_to_text(item) for item in val if item is not None)
    return str(val)


def _parse_date(val: Any) -> Optional[datetime]:
    if isinstance(val, datetime):
        return val
    if isinstance(val, date):
        return datetime(val.year, val.month, val.day)
    if isinstance(val, str):
        text = val.strip()
        if not text:
            return None
        try:
            if "T" in text or "t" in text or " " in text:
                return datetime.fromisoformat(text.replace("Z", "+00:00"))
            return datetime.fromisoformat(text)
        except ValueError:
            return None
    return None


def _compare_values(op: str, left: Any, right: Any) -> bool:
    if op in ("=", "=="):
        # Prevent bool True == 1 / False == 0 accidental equality in formulas.
        if isinstance(left, bool) != isinstance(right, bool):
            return False
        return left == right
    if op in ("!=", "<>"):
        if isinstance(left, bool) != isinstance(right, bool):
            return True
        return left != right
    if left is None or right is None:
        return False
    if isinstance(left, bool) or isinstance(right, bool):
        return False
    if is_real_number(left) and is_real_number(right):
        pass
    elif isinstance(left, str) and isinstance(right, str):
        pass
    else:
        return False
    if op == "<":
        return left < right
    if op == "<=":
        return left <= right
    if op == ">":
        return left > right
    if op == ">=":
        return left >= right
    return False


# ------------------------------------------------------------------ safe function registry

def _fn_isblank(*args: Any) -> bool:
    if len(args) != 1:
        raise ValueError("ISBLANK() 需要 1 个参数")
    return _is_blank(args[0])


def _fn_round(*args: Any) -> Any:
    if not args or not is_real_number(args[0]):
        return None
    if len(args) == 1:
        return round(args[0])
    if len(args) == 2:
        if not is_real_number(args[1]):
            return None
        return round(args[0], int(args[1]))
    raise ValueError("ROUND() 需要 1 或 2 个参数")


def _fn_roundup(*args: Any) -> Any:
    if not args or not is_real_number(args[0]):
        return None
    digits = int(args[1]) if len(args) >= 2 and is_real_number(args[1]) else 0
    if len(args) > 2:
        raise ValueError("ROUNDUP() 最多 2 个参数")
    factor = 10 ** max(-6, min(digits, 6))
    val = args[0] * factor
    return (math.ceil(val) if val >= 0 else math.floor(val)) / factor


def _fn_rounddown(*args: Any) -> Any:
    if not args or not is_real_number(args[0]):
        return None
    digits = int(args[1]) if len(args) >= 2 and is_real_number(args[1]) else 0
    if len(args) > 2:
        raise ValueError("ROUNDDOWN() 最多 2 个参数")
    factor = 10 ** max(-6, min(digits, 6))
    val = args[0] * factor
    return (math.floor(val) if val >= 0 else math.ceil(val)) / factor


def _fn_floor(*args: Any) -> Any:
    if len(args) != 1:
        raise ValueError("FLOOR() 需要 1 个参数")
    return math.floor(args[0]) if is_real_number(args[0]) else None


def _fn_ceil(*args: Any) -> Any:
    if len(args) != 1:
        raise ValueError("CEIL() 需要 1 个参数")
    return math.ceil(args[0]) if is_real_number(args[0]) else None


def _fn_abs(*args: Any) -> Any:
    if len(args) != 1:
        raise ValueError("ABS() 需要 1 个参数")
    return abs(args[0]) if is_real_number(args[0]) else None


def _fn_min(*args: Any) -> Any:
    nums = _iter_numbers(args)
    return min(nums) if nums else None


def _fn_max(*args: Any) -> Any:
    nums = _iter_numbers(args)
    return max(nums) if nums else None


def _fn_sum(*args: Any) -> float:
    return sum(_iter_numbers(args))


def _fn_avg(*args: Any) -> Optional[float]:
    nums = _iter_numbers(args)
    return (sum(nums) / len(nums)) if nums else None


def _fn_count(*args: Any) -> int:
    return len(_iter_numbers(args))


def _fn_counta(*args: Any) -> int:
    return sum(1 for item in _flatten_values(args) if not _is_blank(item))


def _fn_len(*args: Any) -> int:
    if len(args) != 1:
        raise ValueError("LEN() 需要 1 个参数")
    val = args[0]
    if val is None:
        return 0
    if isinstance(val, (list, tuple, dict, str)):
        return len(val)
    return len(_to_text(val))


def _fn_concat(*args: Any) -> str:
    return "".join(_to_text(arg) for arg in args)


def _is_empty_item(val: Any) -> bool:
    return _is_blank(val) or (isinstance(val, str) and not val.strip())


def _dedupe_key(val: Any) -> Any:
    if isinstance(val, bool):
        return ("bool", val)
    if is_real_number(val):
        return ("num", float(val))
    try:
        hash(val)
        return (type(val).__name__, val)
    except TypeError:
        return ("json", json.dumps(val, ensure_ascii=False, sort_keys=True, default=str))


def _fn_compact(*args: Any) -> list[Any]:
    return [item for item in _flatten_values(args) if not _is_empty_item(item)]


def _fn_unique(*args: Any) -> list[Any]:
    seen: set[Any] = set()
    out: list[Any] = []
    for item in _flatten_values(args):
        if _is_empty_item(item):
            continue
        key = _dedupe_key(item)
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def _fn_join(*args: Any) -> str:
    if len(args) not in (1, 2):
        raise ValueError("JOIN() 需要 1 或 2 个参数（列表或值, 分隔符?）")
    sep = _to_text(args[1]) if len(args) == 2 else ", "
    items = [_to_text(item) for item in _flatten_values((args[0],)) if not _is_empty_item(item)]
    return sep.join(items)


def _fn_upper(*args: Any) -> str:
    if len(args) != 1:
        raise ValueError("UPPER() 需要 1 个参数")
    return _to_text(args[0]).upper()


def _fn_lower(*args: Any) -> str:
    if len(args) != 1:
        raise ValueError("LOWER() 需要 1 个参数")
    return _to_text(args[0]).lower()


def _fn_trim(*args: Any) -> str:
    if len(args) != 1:
        raise ValueError("TRIM() 需要 1 个参数")
    return _to_text(args[0]).strip()


def _fn_left(*args: Any) -> Any:
    if len(args) not in (1, 2):
        raise ValueError("LEFT() 需要 1 或 2 个参数")
    text = _to_text(args[0])
    n = 1 if len(args) == 1 else (int(args[1]) if is_real_number(args[1]) else 0)
    return text[:max(0, n)]


def _fn_right(*args: Any) -> Any:
    if len(args) not in (1, 2):
        raise ValueError("RIGHT() 需要 1 或 2 个参数")
    text = _to_text(args[0])
    n = 1 if len(args) == 1 else (int(args[1]) if is_real_number(args[1]) else 0)
    return "" if n <= 0 else text[-n:]


def _fn_mid(*args: Any) -> Any:
    if len(args) != 3:
        raise ValueError("MID() 需要 3 个参数（文本, 起始位置, 长度）")
    text = _to_text(args[0])
    if not is_real_number(args[1]) or not is_real_number(args[2]):
        return ""
    start = max(0, int(args[1]) - 1)  # 1-based like Excel/Feishu
    length = max(0, int(args[2]))
    return text[start:start + length]


def _fn_substitute(*args: Any) -> str:
    if len(args) != 3:
        raise ValueError("SUBSTITUTE() 需要 3 个参数（文本, 旧字符, 新字符）")
    return _to_text(args[0]).replace(_to_text(args[1]), _to_text(args[2]))


def _fn_contains(*args: Any) -> bool:
    if len(args) != 2:
        raise ValueError("CONTAINS() 需要 2 个参数")
    hay, needle = args[0], args[1]
    if hay is None or needle is None:
        return False
    if isinstance(hay, list):
        return needle in hay or any(_to_text(needle).casefold() in _to_text(item).casefold() for item in hay)
    return _to_text(needle).casefold() in _to_text(hay).casefold()


def _fn_startswith(*args: Any) -> bool:
    if len(args) != 2:
        raise ValueError("STARTSWITH() 需要 2 个参数")
    return _to_text(args[0]).startswith(_to_text(args[1]))


def _fn_endswith(*args: Any) -> bool:
    if len(args) != 2:
        raise ValueError("ENDSWITH() 需要 2 个参数")
    return _to_text(args[0]).endswith(_to_text(args[1]))


def _fn_format(*args: Any) -> str:
    if len(args) != 1:
        raise ValueError("FORMAT() 需要 1 个参数")
    return _to_text(args[0])


def _fn_today(*args: Any) -> str:
    if args:
        raise ValueError("TODAY() 不需要参数")
    return date.today().isoformat()


def _fn_now(*args: Any) -> str:
    if args:
        raise ValueError("NOW() 不需要参数")
    return datetime.now().isoformat(timespec="minutes")


def _fn_year(*args: Any) -> Optional[int]:
    if len(args) != 1:
        raise ValueError("YEAR() 需要 1 个参数")
    dt = _parse_date(args[0])
    return dt.year if dt else None


def _fn_month(*args: Any) -> Optional[int]:
    if len(args) != 1:
        raise ValueError("MONTH() 需要 1 个参数")
    dt = _parse_date(args[0])
    return dt.month if dt else None


def _fn_day(*args: Any) -> Optional[int]:
    if len(args) != 1:
        raise ValueError("DAY() 需要 1 个参数")
    dt = _parse_date(args[0])
    return dt.day if dt else None


def _fn_datediff(*args: Any) -> Optional[int]:
    if len(args) not in (2, 3):
        raise ValueError("DATEDIFF() 需要 2 或 3 个参数（开始, 结束, 单位?）")
    d1, d2 = _parse_date(args[0]), _parse_date(args[1])
    if d1 is None or d2 is None:
        return None
    # Strip tz info if mismatched to avoid TypeError.
    if (d1.tzinfo is None) != (d2.tzinfo is None):
        d1, d2 = d1.replace(tzinfo=None), d2.replace(tzinfo=None)
    delta = d2 - d1
    unit = _to_text(args[2]).strip().lower() if len(args) == 3 else "days"
    if unit in ("d", "day", "days"):
        return delta.days
    if unit in ("h", "hour", "hours"):
        return int(delta.total_seconds() // 3600)
    if unit in ("m", "minute", "minutes"):
        return int(delta.total_seconds() // 60)
    if unit in ("s", "second", "seconds"):
        return int(delta.total_seconds())
    return delta.days


def _fn_blank(*args: Any) -> None:
    if args:
        raise ValueError("BLANK() 不需要参数")
    return None


_EAGER_FUNCS: dict[str, Callable[..., Any]] = {
    "isblank": _fn_isblank,
    "empty": _fn_isblank,
    "isnull": _fn_isblank,
    "blank": _fn_blank,
    "round": _fn_round,
    "roundup": _fn_roundup,
    "rounddown": _fn_rounddown,
    "floor": _fn_floor,
    "ceil": _fn_ceil,
    "ceiling": _fn_ceil,
    "abs": _fn_abs,
    "min": _fn_min,
    "max": _fn_max,
    "sum": _fn_sum,
    "avg": _fn_avg,
    "average": _fn_avg,
    "count": _fn_count,
    "counta": _fn_counta,
    "len": _fn_len,
    "length": _fn_len,
    "concat": _fn_concat,
    "concatenate": _fn_concat,
    "join": _fn_join,
    "unique": _fn_unique,
    "compact": _fn_compact,
    "upper": _fn_upper,
    "lower": _fn_lower,
    "trim": _fn_trim,
    "left": _fn_left,
    "right": _fn_right,
    "mid": _fn_mid,
    "substitute": _fn_substitute,
    "contains": _fn_contains,
    "startswith": _fn_startswith,
    "endswith": _fn_endswith,
    "format": _fn_format,
    "text": _fn_format,
    "today": _fn_today,
    "now": _fn_now,
    "year": _fn_year,
    "month": _fn_month,
    "day": _fn_day,
    "datediff": _fn_datediff,
    "datetime_diff": _fn_datediff,
}


# ------------------------------------------------------------------ lazy visitor evaluator

RelationResolver = Callable[[list[str]], Any]


def _to_list(val: Any) -> list[Any]:
    if val is None:
        return []
    if isinstance(val, (list, tuple)):
        return list(val)
    return [val]


class _FormulaEvaluator(DbaseFormulaVisitor):
    def __init__(self, env: dict[str, Any], relation_resolver: Optional[RelationResolver] = None) -> None:
        self.env = env
        self.relation_resolver = relation_resolver
        self._scope_stack: list[dict[str, Any]] = []
        self._iter_steps = 0

    def _consume_iter_step(self) -> None:
        self._iter_steps += 1
        if self._iter_steps > MAX_ITER_STEPS:
            raise ValueError(f"循环计算次数超过上限（{MAX_ITER_STEPS} 次）")

    def visitFormula(self, ctx: DbaseFormulaParser.FormulaContext) -> Any:
        return self.visit(ctx.expr())

    def visitExpr(self, ctx: DbaseFormulaParser.ExprContext) -> Any:
        return self.visit(ctx.orExpr())

    def visitOrExpr(self, ctx: DbaseFormulaParser.OrExprContext) -> Any:
        items = ctx.andExpr()
        if len(items) == 1:
            return self.visit(items[0])
        for item in items:
            if bool(self.visit(item)):
                return True
        return False

    def visitAndExpr(self, ctx: DbaseFormulaParser.AndExprContext) -> Any:
        items = ctx.notExpr()
        if len(items) == 1:
            return self.visit(items[0])
        for item in items:
            if not bool(self.visit(item)):
                return False
        return True

    def visitNotExpr(self, ctx: DbaseFormulaParser.NotExprContext) -> Any:
        if ctx.NOT():
            return not bool(self.visit(ctx.notExpr()))
        return self.visit(ctx.cmpExpr())

    def visitCmpExpr(self, ctx: DbaseFormulaParser.CmpExprContext) -> Any:
        parts = ctx.concatExpr()
        if len(parts) == 1:
            return self.visit(parts[0])
        left = self.visit(parts[0])
        right = self.visit(parts[1])
        op = ctx.getChild(1).getText()
        return _compare_values(op, left, right)

    def visitConcatExpr(self, ctx: DbaseFormulaParser.ConcatExprContext) -> Any:
        parts = ctx.addExpr()
        if len(parts) == 1:
            return self.visit(parts[0])
        return "".join(_to_text(self.visit(part)) for part in parts)

    def visitAddExpr(self, ctx: DbaseFormulaParser.AddExprContext) -> Any:
        parts = ctx.mulExpr()
        val = self.visit(parts[0])
        for idx in range(1, len(parts)):
            op = ctx.getChild(2 * idx - 1).getText()
            right = self.visit(parts[idx])
            if not (is_real_number(val) and is_real_number(right)):
                return None
            val = val + right if op == "+" else val - right
        return val

    def visitMulExpr(self, ctx: DbaseFormulaParser.MulExprContext) -> Any:
        parts = ctx.unaryExpr()
        val = self.visit(parts[0])
        for idx in range(1, len(parts)):
            op = ctx.getChild(2 * idx - 1).getText()
            right = self.visit(parts[idx])
            if not (is_real_number(val) and is_real_number(right)):
                return None
            if op == "*":
                val = val * right
            elif op == "/":
                if right == 0:
                    return None
                val = val / right
            else:
                if right == 0:
                    return None
                val = val % right
        return val

    def visitUnaryExpr(self, ctx: DbaseFormulaParser.UnaryExprContext) -> Any:
        if ctx.atom():
            return self.visit(ctx.atom())
        operand = self.visit(ctx.unaryExpr())
        if not is_real_number(operand):
            return None
        return -operand if ctx.MINUS() else +operand

    def visitParenExpr(self, ctx: DbaseFormulaParser.ParenExprContext) -> Any:
        return self.visit(ctx.expr())

    def visitCallExpr(self, ctx: DbaseFormulaParser.CallExprContext) -> Any:
        call = ctx.funcCall()
        name = call.funcName().getText().lower()
        args = list(call.argList().expr()) if call.argList() else []

        # Lazy control-flow & compatibility functions
        if name == "prop":
            if len(args) != 1:
                raise ValueError("prop() 需要 1 个字段名参数")
            key = self.visit(args[0])
            if not isinstance(key, str) or not key:
                return None
            return self.env.get(key)
        if name == "if":
            if len(args) not in (2, 3):
                raise ValueError("IF() 需要 2 或 3 个参数（条件, 真值, 假值?）")
            if bool(self.visit(args[0])):
                return self.visit(args[1])
            return self.visit(args[2]) if len(args) == 3 else None
        if name == "ifs":
            if len(args) < 2 or len(args) % 2 != 0:
                raise ValueError("IFS() 参数需成对出现：IFS(条件1, 结果1, ...)")
            for idx in range(0, len(args), 2):
                if bool(self.visit(args[idx])):
                    return self.visit(args[idx + 1])
            return None
        if name == "switch":
            if len(args) < 3:
                raise ValueError("SWITCH() 至少需要 3 个参数：SWITCH(表达式, 匹配1, 结果1, ...)")
            target = self.visit(args[0])
            idx = 1
            while idx + 1 < len(args):
                if _compare_values("=", target, self.visit(args[idx])):
                    return self.visit(args[idx + 1])
                idx += 2
            return self.visit(args[idx]) if idx < len(args) else None
        if name in ("coalesce", "ifblank", "ifnull"):
            if not args:
                raise ValueError(f"{name.upper()}() 至少需要 1 个参数")
            for arg in args:
                val = self.visit(arg)
                if not _is_blank(val):
                    return val
            return None
        if name == "and":
            for arg in args:
                if not bool(self.visit(arg)):
                    return False
            return True
        if name == "or":
            for arg in args:
                if bool(self.visit(arg)):
                    return True
            return False
        if name == "let":
            if len(args) < 3 or len(args) % 2 == 0:
                raise ValueError("LET() 参数须为奇数个（至少 3 个）：LET(变量名, 值, ..., 返回表达式)")
            bindings: dict[str, Any] = {}
            self._scope_stack.append(bindings)
            try:
                for idx in range(0, len(args) - 1, 2):
                    var_node = _unwrap_var_node(args[idx])
                    if var_node is None:
                        raise ValueError(f"LET() 第 {idx + 1} 个参数必须是变量名")
                    bindings[var_node.IDENT().getText().lower()] = self.visit(args[idx + 1])
                return self.visit(args[-1])
            finally:
                self._scope_stack.pop()
        if name == "map":
            if len(args) != 2:
                raise ValueError("MAP() 需要 2 个参数（列表, 表达式）")
            items = _to_list(self.visit(args[0]))
            if len(items) > MAX_ITER_ITEMS:
                raise ValueError(f"MAP() 列表长度超过上限（{MAX_ITER_ITEMS} 项）")
            out: list[Any] = []
            for i, item in enumerate(items):
                self._consume_iter_step()
                self._scope_stack.append({"current": item, "index": i})
                try:
                    out.append(self.visit(args[1]))
                finally:
                    self._scope_stack.pop()
            return out
        if name == "filter":
            if len(args) != 2:
                raise ValueError("FILTER() 需要 2 个参数（列表, 条件）")
            items = _to_list(self.visit(args[0]))
            if len(items) > MAX_ITER_ITEMS:
                raise ValueError(f"FILTER() 列表长度超过上限（{MAX_ITER_ITEMS} 项）")
            out = []
            for i, item in enumerate(items):
                self._consume_iter_step()
                self._scope_stack.append({"current": item, "index": i})
                try:
                    if bool(self.visit(args[1])):
                        out.append(item)
                finally:
                    self._scope_stack.pop()
            return out
        if name == "reduce":
            if len(args) != 3:
                raise ValueError("REDUCE() 需要 3 个参数（列表, 初始值, 表达式）")
            items = _to_list(self.visit(args[0]))
            if len(items) > MAX_ITER_ITEMS:
                raise ValueError(f"REDUCE() 列表长度超过上限（{MAX_ITER_ITEMS} 项）")
            acc = self.visit(args[1])
            for i, item in enumerate(items):
                self._consume_iter_step()
                self._scope_stack.append({"acc": acc, "current": item, "index": i})
                try:
                    acc = self.visit(args[2])
                finally:
                    self._scope_stack.pop()
            return acc

        fn = _EAGER_FUNCS.get(name)
        if fn is None:
            raise ValueError(f"不支持的函数：{call.funcName().getText()}()")
        return fn(*(self.visit(arg) for arg in args))

    def visitVarExpr(self, ctx: DbaseFormulaParser.VarExprContext) -> Any:
        key = ctx.IDENT().getText().lower()
        for scope in reversed(self._scope_stack):
            if key in scope:
                return scope[key]
        raise ValueError(f"未知变量：{ctx.IDENT().getText()}")

    def visitFieldExpr(self, ctx: DbaseFormulaParser.FieldExprContext) -> Any:
        segments = [_unbracket_ref(tok.getText()) for tok in ctx.fieldRef().BRACKET_REF()]
        if len(segments) == 1:
            return self.env.get(segments[0])
        if len(segments) - 1 > MAX_RELATION_HOPS:
            raise ValueError(f"跨表引用最多支持 {MAX_RELATION_HOPS} 跳（当前：{len(segments) - 1} 跳）")
        if self.relation_resolver is not None:
            return self.relation_resolver(segments)
        # Fallback if env holds nested dict directly (unit tests).
        cur: Any = self.env.get(segments[0])
        for seg in segments[1:]:
            if isinstance(cur, dict):
                cur = cur.get(seg)
            elif isinstance(cur, list):
                cur = [item.get(seg) for item in cur if isinstance(item, dict) and seg in item]
            else:
                return None
        return cur

    def visitNumberLit(self, ctx: DbaseFormulaParser.NumberLitContext) -> Any:
        raw = ctx.NUMBER().getText()
        return float(raw) if "." in raw else int(raw)

    def visitStringLit(self, ctx: DbaseFormulaParser.StringLitContext) -> Any:
        return _unquote_string(ctx.STRING().getText())

    def visitTrueLit(self, ctx: DbaseFormulaParser.TrueLitContext) -> Any:
        return True

    def visitFalseLit(self, ctx: DbaseFormulaParser.FalseLitContext) -> Any:
        return False

    def visitNullLit(self, ctx: DbaseFormulaParser.NullLitContext) -> Any:
        return None


def eval_formula(
    expr: str,
    env: dict[str, Any],
    *,
    relation_resolver: Optional[RelationResolver] = None,
) -> Any:
    """Safely evaluate a ``DbaseFormula`` expression via ANTLR4 visitor."""
    tree, _refs = parse_formula(expr)
    if tree is None:
        return None
    evaluator = _FormulaEvaluator(env, relation_resolver=relation_resolver)
    return evaluator.visit(tree)
