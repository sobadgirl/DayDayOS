"""Command line for people and AI agents working on a folder of documents.

    PYTHONPATH=<plugin>/dashboard python3 -m doc_store [--root DIR ...] <command>

Every command prints JSON. Writes go through the same code the app uses, so ids, same-name folders, orders and
links stay consistent. Read-only questions ("where is this id", "who links here") are answered from the
per-folder indexes without scanning the documents.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from . import content, journal, ops
from .errors import DocStoreError
from .links import make_link
from .moves import apply_moves, check_moves, plan_moves
from .paths import resolve, roots_of
from .rules import looks_sensitive
from .scope import Scope


def _absolute(raw: str) -> Path:
    return Path(os.path.realpath(raw)) if os.path.isabs(raw) else Path(os.path.realpath(os.path.join(os.getcwd(), raw)))


def _out(value) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="doc_store", description="文档存储与管理层命令行")
    parser.add_argument("--root", action="append", default=[], help="项目目录，可重复；默认当前目录")
    parser.add_argument("--no-stamp", action="store_true", help="不给缺编号的 Markdown 补 _id")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="对账并显示概况与待处理项")
    sub.add_parser("reconcile", help="对账：更新索引、补编号、让文档与同名文件夹保持一致")
    find = sub.add_parser("find", help="按编号或名字找文档")
    find.add_argument("--id")
    find.add_argument("--name")
    back = sub.add_parser("backlinks", help="谁引用了这个文档")
    back.add_argument("path")
    resolve_cmd = sub.add_parser("resolve", help="一条引用现在指向哪里")
    resolve_cmd.add_argument("--from", dest="document", required=True)
    resolve_cmd.add_argument("--path")
    resolve_cmd.add_argument("--id")
    resolve_cmd.add_argument("--label")
    link = sub.add_parser("link", help="生成从 A 指向 B 的标准引用")
    link.add_argument("source")
    link.add_argument("target")
    link.add_argument("--label")
    move = sub.add_parser("move", help="移动/改名（文档与同名文件夹一起）；不加 --yes 只预览")
    move.add_argument("source")
    move.add_argument("target")
    move.add_argument("--yes", action="store_true")
    copy = sub.add_parser("copy", help="整体复制（文档连同同名文件夹），并换新编号")
    copy.add_argument("source")
    copy.add_argument("target")
    sub.add_parser("children", help="列出文件夹内容（按顺序，同名文件夹并入文档）").add_argument("folder")
    sub.add_parser("subfolder", help="为文档创建同名子文档文件夹").add_argument("document")
    dup = sub.add_parser("duplicates", help="列出或处理重复编号")
    dup.add_argument("--resolve", metavar="ID")
    dup.add_argument("--keep", help="保留哪一份为原件（路径）")
    fix = sub.add_parser("fix-links", help="更新过期的引用路径；--seal 补编号；--decode 把转码过的本地中文路径还原成原文")
    fix.add_argument("--seal", action="store_true")
    fix.add_argument("--decode", action="store_true")
    fix.add_argument("--yes", action="store_true", help="不加只列出")
    order = sub.add_parser("order", help="设置文件夹内容顺序")
    order.add_argument("folder")
    order.add_argument("items", nargs="+")
    log = sub.add_parser("journal", help="最近的自动改动")
    log.add_argument("--limit", type=int, default=30)
    trash = sub.add_parser("trash", help="连同子文档移入回收站（被引用时先询问）")
    trash.add_argument("path")
    trash.add_argument("--force", action="store_true")
    read_cmd = sub.add_parser("read", help="读取 Markdown 文档（返回版本、属性、正文与章节）")
    read_target = read_cmd.add_mutually_exclusive_group(required=True)
    read_target.add_argument("--id", help="文档 _id（推荐，改名/移动不影响定位）")
    read_target.add_argument("--path", help="文档路径")
    patch_cmd = sub.add_parser("patch", help="对 Markdown 文档执行结构化补丁（校验版本，不盲目覆写全文）")
    patch_target = patch_cmd.add_mutually_exclusive_group(required=True)
    patch_target.add_argument("--id", help="文档 _id")
    patch_target.add_argument("--path", help="文档路径")
    patch_cmd.add_argument("--expected-version", help="期望的文档版本号（read 返回的 version）")
    patch_cmd.add_argument("--actor", default="agent", help="操作者标识，写入日志")
    patch_cmd.add_argument("--ops", help="JSON 数组格式的补丁操作列表")
    patch_cmd.add_argument("--target", help="replace_text 目标文本")
    patch_cmd.add_argument("--replacement", help="replace_text 或 replace_section 的替换文本")
    patch_cmd.add_argument("--all", action="store_true", help="配合 --target 替换全部匹配")
    patch_cmd.add_argument("--section", help="replace_section 目标章节标题（不含 #）")
    patch_cmd.add_argument("--include-heading", action="store_true", help="配合 --section 一并替换标题行")
    patch_cmd.add_argument("--append", help="append 追加到正文末尾的文本")
    prop_cmd = sub.add_parser("set-prop", help="仅设置或删除 Markdown 的单个 YAML 属性")
    prop_target = prop_cmd.add_mutually_exclusive_group(required=True)
    prop_target.add_argument("--id", help="文档 _id")
    prop_target.add_argument("--path", help="文档路径")
    prop_cmd.add_argument("--expected-version", help="期望的文档版本号")
    prop_cmd.add_argument("--actor", default="agent", help="操作者标识")
    prop_cmd.add_argument("key", help="属性名（不允许修改 _id）")
    prop_cmd.add_argument("value", nargs="?", help="JSON 或普通字符串值")
    prop_cmd.add_argument("--delete", action="store_true", help="删除该属性")
    return parser


def run(argv: list[str]) -> int:
    args = _parser().parse_args(argv)
    roots = roots_of(args.root or [os.getcwd()])
    if not roots:
        print("项目目录不存在。", file=sys.stderr)
        return 2
    scope = Scope(roots, deny=looks_sensitive, stamp=not args.no_stamp)
    try:
        return _dispatch(args, scope, roots)
    except DocStoreError as error:
        print(json.dumps({"error": error.message, "status": error.status}, ensure_ascii=False), file=sys.stderr)
        return 1


def _dispatch(args, scope: Scope, roots: list[Path]) -> int:
    command = args.command
    if command in {"status", "reconcile"}:
        report = scope.refresh()
        _out({"概况": report, "待处理": scope.pending, "引用": {k: (len(v) if isinstance(v, list) else v)
                                                              for k, v in scope.stale_links().items()}})
    elif command == "find":
        scope.refresh(auto=False)
        _out([{"路径": str(path), "id": scope.id_of(path)} for path in scope.find(doc_id=args.id, name=args.name)])
    elif command == "backlinks":
        scope.refresh(auto=False)
        _out([str(path) for path in scope.backlinks(resolve(str(_absolute(args.path)), roots, "查询"))])
    elif command == "resolve":
        scope.refresh(auto=False)
        _out(scope.resolve_link(args.path, args.id, args.label, _absolute(args.document)))
    elif command == "link":
        scope.refresh(auto=False)
        target = _absolute(args.target)
        _out({"markdown": make_link(args.label or target.name, _absolute(args.source), target, scope.id_of(target))})
    elif command == "move":
        moves = check_moves(str(_absolute(args.source)), str(_absolute(args.target)), [str(r) for r in roots], scope, looks_sensitive)
        plan = plan_moves(scope, moves)
        _out(apply_moves(scope, moves, plan["token"]) if args.yes else plan)
    elif command == "copy":
        scope.refresh(auto=False)
        _out(ops.copy_pair(scope, _absolute(args.source), _absolute(args.target)))
    elif command == "children":
        scope.refresh(auto=False)
        _out(scope.children(_absolute(args.folder)))
    elif command == "subfolder":
        scope.refresh(auto=False)
        _out({"folder": str(ops.ensure_children_folder(scope, _absolute(args.document)))})
    elif command == "duplicates":
        scope.refresh(auto=False, stamp=False)
        if args.resolve:
            _out(ops.resolve_duplicate(scope, args.resolve, _absolute(args.keep) if args.keep else None))
        else:
            _out([item for item in scope.pending if item["类型"] in {"重复编号", "重复文件夹"}])
    elif command == "fix-links":
        scope.refresh(auto=False, stamp=False)
        if args.decode:
            _out(ops.decode_encoded_links(scope, dry_run=not args.yes))
        elif not args.yes:
            _out(scope.stale_links())
        else:
            _out(ops.seal_links(scope) if args.seal else ops.fix_stale_links(scope))
    elif command == "order":
        scope.refresh(auto=False)
        _out({"changed": scope.set_order(_absolute(args.folder), args.items)})
    elif command == "journal":
        _out(journal.read(roots[0], args.limit))
    elif command == "trash":
        scope.refresh(auto=False, stamp=False)
        path = _absolute(args.path)
        _out(ops.trash_pair(scope, path, scope._root_of(path) / ".trash", args.force))
    elif command == "read":
        target_path = str(_absolute(args.path)) if args.path else None
        _out(content.read_doc(scope, path=target_path, doc_id=args.id))
    elif command == "patch":
        target_path = str(_absolute(args.path)) if args.path else None
        if args.ops:
            try:
                patch_ops = json.loads(args.ops)
            except ValueError as exc:
                raise DocStoreError(f"--ops 不是合法 JSON：{exc}", 400) from exc
        elif args.target is not None:
            patch_ops = [{"op": "replace_text", "target": args.target, "replacement": args.replacement or "", "all": args.all}]
        elif args.section is not None:
            patch_ops = [{"op": "replace_section", "heading": args.section, "replacement": args.replacement or "", "includeHeading": args.include_heading}]
        elif args.append is not None:
            patch_ops = [{"op": "append", "text": args.append}]
        else:
            raise DocStoreError("请提供 --ops、--target、--section 或 --append。", 400)
        _out(content.patch_doc(scope, path=target_path, doc_id=args.id, expected_version=args.expected_version, ops=patch_ops, actor=args.actor))
    elif command == "set-prop":
        target_path = str(_absolute(args.path)) if args.path else None
        value = None
        if not args.delete:
            if args.value is None:
                raise DocStoreError("请提供属性值，或使用 --delete 删除。", 400)
            try:
                value = json.loads(args.value)
            except ValueError:
                value = args.value
        _out(content.set_prop(scope, path=target_path, doc_id=args.id, expected_version=args.expected_version, key=args.key, value=value, delete=args.delete, actor=args.actor))
    return 0


def main() -> None:
    sys.exit(run(sys.argv[1:]))
