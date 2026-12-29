#!/usr/bin/env python3
"""One-time DayDayOS legacy member -> native Hermes project agents migration.
Default is a snapshot-only plan. No production write/restart unless --apply,
--expect and --offline-confirmed are explicitly supplied after a reviewed plan.
Uses the same official projects_db service as projects.set_agents; no SQL writes.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
from contextlib import closing
from typing import Any

PROFILE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

def homes(home: Path) -> dict[str, Path]:
    directory = home / "profiles"
    return {"default": home, **{p.name: p for p in sorted(directory.iterdir())
        if p.is_dir() and not p.is_symlink() and PROFILE_ID.fullmatch(p.name) and p.name != "default"}} if directory.is_dir() else {"default": home}

def legacy_members(profile_home: Path) -> dict[str, list[str]]:
    import yaml
    file = profile_home / "profile.yaml"
    if not file.is_file():
        return {}
    data = yaml.safe_load(file.read_text(encoding="utf-8")) or {}
    meta = data.get("ui_meta", {}) if isinstance(data, dict) else {}
    namespace = meta.get("daydayos", {}) if isinstance(meta, dict) else {}
    raw = namespace.get("projectMembers", {}) if isinstance(namespace, dict) else None
    if not isinstance(raw, dict):
        raise ValueError(f"Invalid legacy projectMembers metadata at {profile_home.name}")
    parsed: dict[str, list[str]] = {}
    for pid, values in raw.items():
        if not isinstance(pid, str) or not isinstance(values, list):
            raise ValueError(f"Invalid member entry in {profile_home.name}")
        found = []
        for value in values:
            name = value.get("profileId") if isinstance(value, dict) else None
            if not isinstance(name, str) or not PROFILE_ID.fullmatch(name):
                raise ValueError(f"Invalid legacy member in project {pid}")
            if name not in found:
                found.append(name)
        parsed[pid] = sorted(found)
    return parsed

def copy_db(source: Path, dest: Path) -> None:
    if not source.is_file():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    stat = source.stat()
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)) as reader:
        with closing(sqlite3.connect(dest)) as writer:
            reader.backup(writer)
    os.utime(dest, ns=(stat.st_atime_ns, stat.st_mtime_ns))


def native_schema(path: Path) -> bool:
    if not path.is_file():
        return False
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)) as conn:
        return conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_agents'").fetchone() is not None


def project_signature(project: Any) -> str:
    values = [project.primary_path, sorted(folder.path for folder in project.folders)]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()

def collisions(roots: dict[str, Path]) -> list[dict[str, Any]]:
    rows: dict[str, list[tuple[str, str]]] = {}
    for profile, path in roots.items():
        db = path / "projects.db"
        if not db.is_file():
            continue
        with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)) as conn:
            for pid, root in conn.execute("SELECT id, primary_path FROM projects"):
                rows.setdefault(str(pid), []).append((profile, str(root or "")))
    return [{"projectId": pid, "profiles": [owner for owner, _ in entries]}
            for pid, entries in rows.items() if len({path for _, path in entries}) > 1]

def make_plan(home: Path, pdb: Any) -> dict[str, Any]:
    source_homes = homes(home)
    legacy = {owner: legacy_members(path) for owner, path in source_homes.items()}
    conflicts = collisions(source_homes)
    lines, blocked = [], list(conflicts)
    with tempfile.TemporaryDirectory(prefix="daydayos-native-project-plan-") as tmp:
        snapshot = Path(tmp)
        for owner, source in source_homes.items():
            dest = snapshot if owner == "default" else snapshot / "profiles" / owner
            copy_db(source / "projects.db", dest / "projects.db")
        shared = snapshot / "projects.db"
        # Let official storage import its own old databases in the snapshot only.
        # A copied SQLite DB can have a different size from its source (WAL); consult the
        # native migration marker against the ORIGINAL file's signature before simulating.
        for owner in sorted(source_homes):
            migrate = True
            source = source_homes[owner] / "projects.db"
            if owner != "default" and native_schema(shared) and source.is_file():
                with closing(sqlite3.connect(shared.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
                    marker = conn.execute("SELECT value FROM project_meta WHERE key=?", (f"migrated_profile:{owner}",)).fetchone()
                stat = source.stat()
                migrate = marker is None or marker[0] != f"{stat.st_mtime_ns}:{stat.st_size}"
            with pdb.connect_closing(shared, profile=owner, migrate=migrate) as conn:
                pdb.list_projects(conn, profile=owner, include_archived=True)
        for owner, projects in legacy.items():
            with pdb.connect_closing(shared, profile=owner, migrate=False) as conn:
                for pid, members in sorted(projects.items()):
                    if not members:
                        continue
                    project = pdb.get_project(conn, pid, profile=owner)
                    missing = [name for name in members if name not in source_homes]
                    if project is None or project.id != pid or project.archived or missing:
                        blocked.append({"projectId": pid, "profile": owner, "missingProfiles": missing,
                                        "reason": "unknown/archived project or missing BOT"})
                        continue
                    before = sorted(project.agents)
                    after = sorted(set(before) | set(members) | {owner})
                    if before != after:
                        lines.append({"id": pid, "profile": owner, "before": before, "after": after, "rootSignature": project_signature(project)})
    # Two old owners for the same ID must not independently replace one another's set.
    grouped: dict[str, dict] = {}
    for item in lines:
        prior = grouped.get(item["id"])
        if prior:
            if prior["before"] != item["before"]:
                blocked.append({"projectId": item["id"], "reason": "inconsistent native roster"})
            prior["after"] = sorted(set(prior["after"]) | set(item["after"]))
        else:
            grouped[item["id"]] = item
    plan = {"nativeSharing": True, "homeSignature": hashlib.sha256(str(home.resolve()).encode()).hexdigest(), "changes": sorted(grouped.values(), key=lambda x: x["id"]), "blocked": sorted(blocked, key=lambda item: json.dumps(item, sort_keys=True))}
    plan["sha256"] = hashlib.sha256(json.dumps(plan, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return plan

def apply_plan(home: Path, pdb: Any, plan: dict, receipt: Path) -> None:
    if plan["blocked"]:
        raise ValueError("Plan has blocked projects; no writes performed.")
    if not native_schema(home / "projects.db"):
        raise ValueError("Apply only after official Hermes upgrade initialized the shared project store.")
    if plan["homeSignature"] != hashlib.sha256(str(home.resolve()).encode()).hexdigest():
        raise ValueError("Migration plan belongs to another home.")
    if receipt.exists():
        raise ValueError("Migration receipt exists: do not re-apply old membership after cutover.")
    receipt.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive durable receipt before mutations prevents blind double execution after a crash.
    with receipt.open("x", encoding="utf-8") as handle:
        json.dump({"state": "pending", "plan": plan}, handle, ensure_ascii=False, indent=2)
    source_homes = homes(home)
    shared = home / "projects.db"
    backup_dir = receipt.parent / (receipt.stem + "-backup")
    for owner, path in source_homes.items():
        copy_db(path / "projects.db", backup_dir / owner / "projects.db")
    for owner in sorted(source_homes):
        with pdb.connect_closing(shared, profile=owner) as conn:
            pdb.list_projects(conn, profile=owner, include_archived=True)
    for item in plan["changes"]:
        with pdb.connect_closing(shared, profile=item["profile"], migrate=False) as conn:
            row = pdb.get_project(conn, item["id"], profile=item["profile"])
            if row is None or row.id != item["id"] or sorted(row.agents) != item["before"] or project_signature(row) != item["rootSignature"]:
                raise RuntimeError("Native project changed since plan; stopped. Inspect pending receipt and backups.")
            saved = pdb.set_project_agents(conn, item["id"], item["after"], profile=item["profile"])
            if sorted(saved.agents) != item["after"]:
                raise RuntimeError("Native write not confirmed. Inspect pending receipt and backups.")
    receipt.write_text(json.dumps({"state": "complete", "plan": plan}, ensure_ascii=False, indent=2), encoding="utf-8")

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", type=Path, required=True, help="Hermes host root; explicitly provide isolated home or the approved real home")
    parser.add_argument("--upstream", type=Path, required=True, help="Unchanged Hermes v1.1.x checkout")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--expect", help="Exact sha256 of a reviewed dry-run plan")
    parser.add_argument("--offline-confirmed", action="store_true")
    parser.add_argument("--receipt", type=Path)
    args = parser.parse_args()
    home = args.home.expanduser().resolve()
    if not home.is_dir():
        parser.error("--home does not exist")
    upstream = args.upstream.expanduser().resolve()
    if not (upstream / "hermes_cli" / "projects_db.py").is_file():
        parser.error("--upstream is not a Hermes checkout")
    # Imports may bootstrap Hermes configuration. Keep those side effects away from the user's home;
    # project reads and writes below always use an explicit DB path and profile.
    with tempfile.TemporaryDirectory(prefix="daydayos-migration-runtime-") as runtime_home:
        os.environ["HERMES_HOME"] = runtime_home
        sys.path.insert(0, str(upstream))
        sys.dont_write_bytecode = True
        from hermes_cli import projects_db as pdb
        if not callable(getattr(pdb, "set_project_agents", None)):
            parser.error("Target does not support native shared projects")
        plan = make_plan(home, pdb)
        print(json.dumps(plan, ensure_ascii=False, indent=2))
        if args.apply:
            if not args.offline_confirmed or not args.receipt or args.expect != plan["sha256"]:
                parser.error("--apply requires --offline-confirmed, --receipt and --expect matching current plan")
            apply_plan(home, pdb, plan, args.receipt.expanduser().resolve())

if __name__ == "__main__":
    main()
