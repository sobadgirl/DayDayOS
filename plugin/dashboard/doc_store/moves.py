"""Move and rename, one preview and one apply, for a document together with its same-name folder.

What changes with the old, synchronous scheme: the documents that need their links rewritten are found
through the index (who links here) instead of reading every document in the project; the document and
its folder move as one pair; and links that carry an ``id:`` keep working even where this step cannot
rewrite them.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

from . import dbase_config, dbase_refs, file_index, frontmatter, journal, refs_index
from .errors import DocStoreError
from .fsutil import atomic_write
from .links import Moves, moved, rewrite_all
from .paths import Deny, check_target_parent, free, inside, resolve, roots_of, walk
from .rules import MAX_DOCUMENT_BYTES, dbase_config_name, is_database, is_document
from .scope import Scope


def pair_moves(scope: Scope, source: Path, target: Path) -> Moves:
    """``source`` becomes ``target``; paired data folder and ``.<stem>_dbase_config`` follow along."""
    moves: Moves = [(source, target)]
    if source.is_file() and is_document(source.name):
        folder = scope.paired_folder(source)
        if folder is not None:
            moves.append((folder, target.parent / target.stem))
        if is_database(source.name):
            cfg_dir = dbase_config.find_config_for_db(source, scope.roots, scope.id_of(source), deny=scope.deny)
            if cfg_dir is not None:
                moves.append((cfg_dir, target.parent / dbase_config_name(target.stem)))
    elif source.is_dir():
        doc = scope.paired_doc(source)
        if doc is not None and not doc.is_relative_to(source):
            moves.append((doc, target.parent / (target.name + doc.suffix)))
            if is_database(doc.name):
                cfg_dir = dbase_config.find_config_for_db(doc, scope.roots, scope.id_of(doc), deny=scope.deny)
                if cfg_dir is not None:
                    moves.append((cfg_dir, target.parent / dbase_config_name(target.name)))
    return moves


def check_moves(source_raw: str, target_raw: str, folders: list[str], scope: Scope, deny: Deny) -> Moves:
    roots = roots_of(folders)
    if not roots:
        raise DocStoreError("项目目录在这台机器上不存在。", 404)
    source, target = resolve(source_raw, roots), resolve(target_raw, roots)
    if source in roots:
        raise DocStoreError("不能移动项目目录本身。", 403)
    if source.is_symlink():
        raise DocStoreError("不支持移动符号链接。", 400)
    if not source.exists():
        raise DocStoreError("源文件不存在。", 404)
    if source == target:
        raise DocStoreError("新位置和原来相同。", 400)
    if target.is_relative_to(source):
        raise DocStoreError("不能把文件夹移进它自己里面。", 400)
    if not free(target, source):
        raise DocStoreError("目标位置已经有同名的文件或文件夹。", 409)
    scope.ensure_loaded()
    moves = pair_moves(scope, source, target)
    for origin, destination in moves:
        contents = walk(origin) if origin.is_dir() else ()
        if deny(origin) or deny(destination) or any(deny(entry) for entry in contents):
            raise DocStoreError("包含受保护的凭据文件，不能移动。", 403)
    for origin, destination in moves[1:]:
        if not free(destination, origin):
            raise DocStoreError("配对的子文档文件夹（或文档）在目标位置已有同名项目，请先处理。", 409)
        if not inside(destination, roots):
            raise DocStoreError("只能移动当前项目目录里的文件。", 403)
    for origin, destination in moves:
        if any(destination.is_relative_to(other) for other, _ in moves if other != origin):
            raise DocStoreError("不能把文档移进它自己的子文档文件夹里。", 400)
    check_target_parent(target)
    return moves


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _rewrite_document(text: str, document: Path, moves: Moves, root: Path, names) -> tuple[str, list[dict]]:
    if is_database(document.name):
        return dbase_refs.rewrite_dbase(text, document, moves, root, names)
    return rewrite_all(text, document, moves, root, names)


def plan_moves(scope: Scope, moves: Moves) -> dict:
    scope.ensure_loaded()
    candidates = set(scope.candidates_for_moves(moves))
    for source, _ in moves:
        if source.is_file() and is_document(source.name):
            candidates.add(source)
    pattern_hits: dict[Path, list[str]] = {}
    for root in scope.roots:
        for db_path, matched_patterns in refs_index.pattern_matches_for_moves(root, moves).items():
            pattern_hits.setdefault(db_path, []).extend(matched_patterns)
    files, skipped = [], []
    digest = hashlib.sha256("\0".join(f"{a}\0{b}" for a, b in moves).encode())
    for document in sorted(candidates):
        try:
            if document.stat().st_size > MAX_DOCUMENT_BYTES:
                skipped.append({"path": str(document), "reason": "文件太大"})
                continue
            data = document.read_bytes()
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            skipped.append({"path": str(document), "reason": "不是 UTF-8 文本"})
            continue
        except OSError:
            skipped.append({"path": str(document), "reason": "无法读取"})
            continue
        _, changes = _rewrite_document(text, document, moves, scope._root_of(document), scope.names)
        if changes:
            files.append({"path": str(document), "newPath": str(moved(document, moves)), "changes": changes, "hash": _digest(data)})
            digest.update(f"\0{document}\0{_digest(data)}".encode())
        if document in pattern_hits:
            skipped.append({
                "path": str(document),
                "reason": f"数据源含通配符或正则（{', '.join(pattern_hits[document])}），未自动改写",
            })
    first = moves[0]
    return {"source": str(first[0]), "target": str(first[1]), "isFolder": first[0].is_dir(), "files": files,
            "skipped": skipped, "truncated": scope.truncated, "token": digest.hexdigest(),
            "companion": {"source": str(moves[1][0]), "target": str(moves[1][1])} if len(moves) > 1 else None}


def apply_moves(scope: Scope, moves: Moves, token: str) -> dict:
    plan = plan_moves(scope, moves)
    if plan["token"] != token:
        raise DocStoreError("预览之后文件有变化，请重新预览。", 409)
    # Compute the new texts while every link target is still where the document says.
    rewrites = []
    for entry in plan["files"]:
        document = Path(entry["path"])
        text = document.read_bytes().decode("utf-8")
        rewrites.append((entry, _rewrite_document(text, document, moves, scope._root_of(document), scope.names)[0].encode("utf-8")))
    done: Moves = []
    try:
        for source, target in moves:
            target.parent.mkdir(parents=True, exist_ok=True)
            os.rename(source, target)
            done.append((source, target))
    except OSError as exc:
        for source, target in reversed(done):  # a half-moved pair is put back
            try:
                os.rename(target, source)
            except OSError:
                pass
        journal.log(scope._root_of(moves[0][0]), "移动", {"从": str(moves[0][0]), "到": str(moves[0][1])}, f"失败：{exc.strerror or exc}")
        raise DocStoreError(f"移动失败：{exc.strerror or exc}", 500) from exc
    updated, failed = [], []
    for entry, data in rewrites:
        path = Path(entry["newPath"])
        try:
            if _digest(path.read_bytes()) != entry["hash"]:
                failed.append({"path": str(path), "reason": "内容刚被修改，链接未更新"})
                continue
            atomic_write(path, data)
            updated.append(str(path))
        except OSError as exc:
            failed.append({"path": str(path), "reason": exc.strerror or str(exc)})
    for _, new_path in moves:
        if new_path.is_file() and is_database(new_path.name):
            dbase_config.sync_config_key(new_path)
    # In-place update index.sqlite paths for API-driven moves so rowid, FTS5 and last_accessed stay intact.
    by_root: dict[Path, list[tuple[Path, Path]]] = {}
    for source, target in done:
        src_root = scope._root_of(source)
        if src_root == scope._root_of(target):
            by_root.setdefault(src_root, []).append((source, target))
    for root, root_pairs in by_root.items():
        file_index.apply_moves(root, root_pairs)
    journal.log(scope._root_of(moves[0][1]), "移动", {"从": [str(a) for a, _ in moves], "到": [str(b) for _, b in moves],
                                                        "改写": len(updated), "失败": len(failed)})
    scope.refresh()
    return {"source": plan["source"], "target": plan["target"], "updated": updated, "failed": failed,
            "companion": plan["companion"]}
