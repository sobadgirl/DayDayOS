"""DayDayOS Hub client bridge for the official DayDayOS backend plugin.

Design invariants:
- Credentials (`access_token`, `refresh_token`) live ONLY on the local machine in
  `~/.daydayos-hub/providers.json` (mode `0600`, overrideable via `DAYDAYOS_HUB_HOME`).
  Raw tokens are never returned to the browser or written into project directories.
- Per-project `.daydayos-hub.yaml` stores ONLY non-secret binding metadata
  (`version`, `endpoint`, `hub_id`, `project_id`, `project_name`, `collab_enabled`,
  `sync_mode`, `ignore`).
- DayDayOS stays 100% usable offline: unreachable Hubs return structured
  `offline: True` status instead of throwing hard failures when inspecting bindings.
"""

from __future__ import annotations

import json
import os
import stat
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Optional

BINDING_FILENAME = ".daydayos-hub.yaml"
DEFAULT_IGNORE_PATTERNS = ["~$*", "*.tmp", ".env*", ".daydayos/**"]
DEFAULT_SYNC_MODE = "auto"


class HubClientError(Exception):
    def __init__(self, status: int, message: str, *, code: str = "hub_error") -> None:
        super().__init__(message)
        self.status = status
        self.message = message
        self.code = code


def _hub_home() -> Path:
    override = os.environ.get("DAYDAYOS_HUB_HOME", "").strip()
    return Path(override).expanduser() if override else (Path.home() / ".daydayos-hub")


def providers_path() -> Path:
    return _hub_home() / "providers.json"


def normalize_endpoint(raw: str) -> str:
    value = raw.strip().rstrip("/")
    parsed = urllib.parse.urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HubClientError(400, "请输入有效的 Hub 服务地址（需以 http:// 或 https:// 开头）。", code="invalid_endpoint")
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}".rstrip("/")


def _write_json_private(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f"{path.suffix}.{os.getpid()}.tmp")
    encoded = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, encoded.encode("utf-8"))
    finally:
        os.close(fd)
    try:
        os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass
    tmp.replace(path)
    try:
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass


def load_providers() -> dict[str, Any]:
    path = providers_path()
    if not path.is_file():
        return {"active": None, "providers": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {"active": None, "providers": {}}
    if not isinstance(data, dict):
        return {"active": None, "providers": {}}
    providers = data.get("providers")
    if not isinstance(providers, dict):
        providers = {}
    return {"active": data.get("active"), "providers": providers}


def save_providers(state: dict[str, Any]) -> None:
    _write_json_private(providers_path(), state)


def _active_provider_entry(endpoint: Optional[str] = None) -> Optional[dict[str, Any]]:
    state = load_providers()
    providers: dict[str, Any] = state["providers"]
    target = normalize_endpoint(endpoint) if endpoint else state.get("active")
    if target and isinstance(providers.get(target), dict):
        return dict(providers[target])
    if not endpoint and len(providers) == 1:
        only = next(iter(providers.values()))
        if isinstance(only, dict):
            return dict(only)
    return None


def _public_session(entry: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not entry:
        return {"loggedIn": False, "endpoint": None, "user": None}
    user = entry.get("user") if isinstance(entry.get("user"), dict) else None
    return {
        "loggedIn": bool(entry.get("access_token")),
        "endpoint": entry.get("endpoint"),
        "user": {
            "user_id": user.get("user_id"),
            "username": user.get("username"),
            "is_platform_admin": bool(user.get("is_platform_admin", False)),
        }
        if user
        else None,
        "updatedAt": entry.get("updated_at"),
    }


def get_auth_status() -> dict[str, Any]:
    return _public_session(_active_provider_entry())


def _http_json(
    method: str,
    url: str,
    *,
    body: Optional[dict[str, Any]] = None,
    token: Optional[str] = None,
    timeout: float = 8.0,
) -> dict[str, Any]:
    headers = {"Accept": "application/json"}
    data_bytes = None
    if body is not None:
        data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        detail = raw
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and parsed.get("detail"):
                detail = str(parsed["detail"])
        except Exception:
            pass
        raise HubClientError(exc.code, detail or f"Hub 请求失败（HTTP {exc.code}）。", code="http_error") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise HubClientError(503, "无法连接 DayDayOS Hub 服务，已保持本地离线模式。", code="offline") from exc


def _refresh_entry(entry: dict[str, Any]) -> dict[str, Any]:
    refresh_token = entry.get("refresh_token")
    endpoint = entry.get("endpoint")
    if not refresh_token or not endpoint:
        raise HubClientError(401, "Hub 登录态已失效，请重新登录。", code="auth_expired")
    pair = _http_json("POST", f"{endpoint}/api/v1/auth/refresh", body={"refresh_token": refresh_token})
    me = _http_json("GET", f"{endpoint}/api/v1/me", token=pair["access_token"])
    now = int(time.time())
    updated = {
        **entry,
        "access_token": pair["access_token"],
        "refresh_token": pair.get("refresh_token", refresh_token),
        "expires_at": now + int(pair.get("expires_in", 86400)),
        "user": me,
        "updated_at": now,
    }
    state = load_providers()
    state["active"] = endpoint
    state["providers"][endpoint] = updated
    save_providers(state)
    return updated


def _authed_request(
    method: str,
    path: str,
    *,
    endpoint: Optional[str] = None,
    body: Optional[dict[str, Any]] = None,
) -> Any:
    entry = _active_provider_entry(endpoint)
    if not entry or not entry.get("access_token"):
        raise HubClientError(401, "尚未登录 DayDayOS Hub。", code="unauthenticated")
    base = entry["endpoint"]
    url = f"{base}{path}"
    try:
        return _http_json(method, url, body=body, token=entry["access_token"])
    except HubClientError as exc:
        if exc.status == 401 and entry.get("refresh_token"):
            refreshed = _refresh_entry(entry)
            return _http_json(method, url, body=body, token=refreshed["access_token"])
        raise


def login(endpoint: str, username: str, password: str) -> dict[str, Any]:
    base = normalize_endpoint(endpoint)
    pair = _http_json("POST", f"{base}/api/v1/auth/login", body={"username": username.strip(), "password": password})
    me = _http_json("GET", f"{base}/api/v1/me", token=pair["access_token"])
    now = int(time.time())
    entry = {
        "endpoint": base,
        "access_token": pair["access_token"],
        "refresh_token": pair.get("refresh_token", ""),
        "expires_at": now + int(pair.get("expires_in", 86400)),
        "user": me,
        "updated_at": now,
    }
    state = load_providers()
    state["active"] = base
    state["providers"][base] = entry
    save_providers(state)
    return _public_session(entry)


def register(endpoint: str, username: str, password: str, email: Optional[str] = None) -> dict[str, Any]:
    base = normalize_endpoint(endpoint)
    payload: dict[str, Any] = {"username": username.strip(), "password": password}
    if email and email.strip():
        payload["email"] = email.strip()
    pair = _http_json("POST", f"{base}/api/v1/auth/register", body=payload)
    me = _http_json("GET", f"{base}/api/v1/me", token=pair["access_token"])
    now = int(time.time())
    entry = {
        "endpoint": base,
        "access_token": pair["access_token"],
        "refresh_token": pair.get("refresh_token", ""),
        "expires_at": now + int(pair.get("expires_in", 86400)),
        "user": me,
        "updated_at": now,
    }
    state = load_providers()
    state["active"] = base
    state["providers"][base] = entry
    save_providers(state)
    return _public_session(entry)


def logout(endpoint: Optional[str] = None) -> dict[str, Any]:
    """Remove stored Hub credentials locally. Never modifies or deletes any local project files."""
    state = load_providers()
    target = normalize_endpoint(endpoint) if endpoint else state.get("active")
    if target and target in state["providers"]:
        del state["providers"][target]
    if state.get("active") == target:
        state["active"] = next(iter(state["providers"]), None)
    save_providers(state)
    return _public_session(_active_provider_entry())


def list_hubs(query: str = "") -> dict[str, Any]:
    session = get_auth_status()
    if not session["loggedIn"]:
        return {"session": session, "offline": False, "mine": [], "discover": []}
    try:
        mine = _authed_request("GET", "/api/v1/hubs/mine")
        q = urllib.parse.urlencode({"q": query.strip()}) if query.strip() else ""
        discover = _authed_request("GET", f"/api/v1/hubs/discover{('?' + q) if q else ''}")
        return {"session": session, "offline": False, "mine": mine, "discover": discover}
    except HubClientError as exc:
        if exc.code == "offline":
            return {"session": session, "offline": True, "error": exc.message, "mine": [], "discover": []}
        raise


def create_hub(slug: str, display_name: str = "", description: str = "", visibility: str = "private") -> dict[str, Any]:
    return _authed_request(
        "POST",
        "/api/v1/hubs",
        body={"slug": slug.strip(), "display_name": display_name.strip(), "description": description.strip(), "visibility": visibility},
    )


def subscribe_hub(hub_id: str) -> dict[str, Any]:
    return _authed_request("POST", f"/api/v1/hubs/{urllib.parse.quote(hub_id, safe='')}/subscribe")


def create_remote_project(hub_id: str, name: str, description: str = "", visibility: str = "hub_internal") -> dict[str, Any]:
    return _authed_request(
        "POST",
        f"/api/v1/hubs/{urllib.parse.quote(hub_id, safe='')}/projects",
        body={"name": name.strip(), "description": description.strip(), "visibility": visibility},
    )


def hub_overview(hub_id: str) -> dict[str, Any]:
    safe_id = urllib.parse.quote(hub_id, safe="")
    try:
        return _authed_request("GET", f"/api/v1/hubs/{safe_id}/overview")
    except HubClientError as exc:
        if exc.code == "offline":
            return {"offline": True, "error": exc.message}
        raise


# --- .daydayos-hub.yaml (non-secret binding metadata only) --------------------

def _strip_quotes(raw: str) -> str:
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        return value[1:-1]
    return value


def _yaml_scalar(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    text = str(value)
    if text == "" or any(ch in text for ch in (":", "#", '"', "'", "\n", "*", "[", "]", "{", "}")) or text.strip() != text:
        return json.dumps(text, ensure_ascii=False)
    return text


def _dump_binding_yaml(data: dict[str, Any]) -> str:
    lines = [
        f"version: {int(data.get('version', 1))}",
        f"endpoint: {_yaml_scalar(data['endpoint'])}",
        f"hub_id: {_yaml_scalar(data['hub_id'])}",
        f"project_id: {_yaml_scalar(data['project_id'])}",
    ]
    if data.get("project_name"):
        lines.append(f"project_name: {_yaml_scalar(data['project_name'])}")
    lines.append(f"collab_enabled: {_yaml_scalar(bool(data.get('collab_enabled', True)))}")
    lines.append(f"sync_mode: {_yaml_scalar(data.get('sync_mode') or DEFAULT_SYNC_MODE)}")
    ignore = data.get("ignore") or DEFAULT_IGNORE_PATTERNS
    lines.append("ignore:")
    for item in ignore:
        lines.append(f"  - {_yaml_scalar(item)}")
    return "\n".join(lines) + "\n"


def _parse_binding_yaml(raw: str) -> dict[str, Any]:
    try:
        import yaml  # type: ignore[import-not-found]

        loaded = yaml.safe_load(raw)
        if isinstance(loaded, dict):
            return loaded
    except Exception:
        pass
    out: dict[str, Any] = {}
    ignore: list[str] = []
    in_ignore = False
    for line in raw.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if in_ignore and stripped.startswith("- "):
            ignore.append(_strip_quotes(stripped[2:]))
            continue
        in_ignore = False
        if ":" not in line:
            continue
        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()
        if key == "ignore" and not val:
            in_ignore = True
            continue
        if val.lower() in {"true", "false"}:
            out[key] = val.lower() == "true"
        elif val.isdigit():
            out[key] = int(val)
        else:
            out[key] = _strip_quotes(val)
    if ignore:
        out["ignore"] = ignore
    return out


def read_project_binding(project_root: Path) -> Optional[dict[str, Any]]:
    path = project_root / BINDING_FILENAME
    if not path.is_file():
        return None
    raw = _parse_binding_yaml(path.read_text(encoding="utf-8"))
    endpoint = str(raw.get("endpoint") or "").strip()
    hub_id = str(raw.get("hub_id") or "").strip()
    project_id = str(raw.get("project_id") or "").strip()
    if not endpoint or not hub_id or not project_id:
        return None
    return {
        "version": int(raw.get("version", 1)),
        "endpoint": endpoint,
        "hub_id": hub_id,
        "project_id": project_id,
        "project_name": str(raw.get("project_name") or ""),
        "collab_enabled": bool(raw.get("collab_enabled", True)),
        "sync_mode": str(raw.get("sync_mode") or DEFAULT_SYNC_MODE),
        "ignore": list(raw.get("ignore") or DEFAULT_IGNORE_PATTERNS),
    }


def write_project_binding(
    project_root: Path,
    *,
    endpoint: str,
    hub_id: str,
    project_id: str,
    project_name: str = "",
    collab_enabled: bool = True,
    sync_mode: str = DEFAULT_SYNC_MODE,
    ignore: Optional[list[str]] = None,
) -> dict[str, Any]:
    clean_endpoint = normalize_endpoint(endpoint)
    if not hub_id.strip() or not project_id.strip():
        raise HubClientError(400, "缺少 hub_id 或 project_id，无法绑定。", code="invalid_binding")
    if sync_mode not in {"auto", "manual"}:
        raise HubClientError(400, "sync_mode 仅支持 auto 或 manual。", code="invalid_binding")
    payload = {
        "version": 1,
        "endpoint": clean_endpoint,
        "hub_id": hub_id.strip(),
        "project_id": project_id.strip(),
        "project_name": project_name.strip(),
        "collab_enabled": bool(collab_enabled),
        "sync_mode": sync_mode,
        "ignore": list(ignore) if ignore else list(DEFAULT_IGNORE_PATTERNS),
    }
    target = project_root / BINDING_FILENAME
    tmp = target.with_suffix(".yaml.tmp")
    tmp.write_text(_dump_binding_yaml(payload), encoding="utf-8")
    tmp.replace(target)
    return payload


def remove_project_binding(project_root: Path) -> bool:
    target = project_root / BINDING_FILENAME
    if target.is_file():
        target.unlink()
        return True
    return False


def project_hub_status(project_root: Path) -> dict[str, Any]:
    binding = read_project_binding(project_root)
    if binding is None:
        return {"bound": False, "binding": None, "status": "local-only", "session": get_auth_status()}
    entry = _active_provider_entry(binding["endpoint"])
    if not entry or not entry.get("access_token"):
        return {
            "bound": True,
            "binding": binding,
            "status": "unauthenticated",
            "session": _public_session(entry),
            "message": "已绑定远程项目，登录对应 DayDayOS Hub 后即可在线同步。",
        }
    return {
        "bound": True,
        "binding": binding,
        "status": "ready",
        "session": _public_session(entry),
    }


def mint_project_sync_ticket(
    project_root: Path,
    *,
    doc_id: Optional[str] = None,
    room_id: Optional[str] = None,
) -> dict[str, Any]:
    binding = read_project_binding(project_root)
    if binding is None:
        raise HubClientError(404, "当前项目尚未绑定 DayDayOS Hub（缺少 .daydayos-hub.yaml）。", code="not_bound")
    body: dict[str, Any] = {}
    if doc_id and doc_id.strip():
        body["doc_id"] = doc_id.strip()
    if room_id and room_id.strip():
        body["room_id"] = room_id.strip()
    safe_project = urllib.parse.quote(binding["project_id"], safe="")
    ticket = _authed_request(
        "POST",
        f"/api/v1/projects/{safe_project}/sync-ticket",
        endpoint=binding["endpoint"],
        body=body,
    )
    return {
        **ticket,
        "endpoint": binding["endpoint"],
        "hub_id": binding["hub_id"],
        "project_id": binding["project_id"],
    }


# --- Raw binary HTTP & Hub management / asset / lock / comment proxies --------

import fnmatch
import hashlib
import io
import mimetypes
import re
import shutil
import zipfile

SYNC_STATE_REL = Path(".daydayos") / "hub-sync-state.json"
SYNC_TRASH_REL = Path(".trash") / "hub-sync"
COLLAB_TEXT_SUFFIXES = frozenset({".md", ".markdown", ".txt"})
_IGNORED_NAMES = frozenset({".DS_Store", "Thumbs.db", "desktop.ini", BINDING_FILENAME})
_IGNORED_PARTS = frozenset({".git", ".daydayos", ".trash", "node_modules", "__pycache__"})
_IGNORED_FILES = frozenset({
    ".files.jsonl", ".files.index.jsonl", ".index.jsonl",
    ".trash.jsonl", ".trash.index.jsonl", ".env", "auth.json",
})
_PRIVATE_PROFILE_DIRS = frozenset({"memories", "sessions", ".git", "__pycache__", ".pytest_cache"})
_PRIVATE_PROFILE_FILES = frozenset({"auth.json", ".backup.lock", "gateway.pid", "gateway_state.json", "response_store.db"})
_FORBIDDEN_CONFIG_KEYS = frozenset({"token", "access_token", "refresh_token", "password", "secret", "api_key", "credentials"})
_SAFE_SEG_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_FRONTMATTER_ID_RE = re.compile(r"^_id:[ \t]*([^\r\n]*)", re.MULTILINE)


def _quote_seg(value: str) -> str:
    return urllib.parse.quote(value, safe="")


def _sanitize_seg(value: str, fallback: str = "default") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", (value or "").strip()).strip(".-")
    if not cleaned or cleaned in {".", ".."} or not _SAFE_SEG_RE.match(cleaned):
        return fallback
    return cleaned


def _http_raw(
    method: str,
    url: str,
    *,
    data: Optional[bytes] = None,
    headers: Optional[dict[str, str]] = None,
    timeout: float = 20.0,
) -> tuple[bytes, dict[str, str]]:
    req = urllib.request.Request(url, data=data, headers=dict(headers or {}), method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read(), dict(resp.headers.items())
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        detail = raw
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and parsed.get("detail"):
                detail = str(parsed["detail"])
        except Exception:
            pass
        raise HubClientError(exc.code, detail or f"Hub 请求失败（HTTP {exc.code}）。", code="http_error") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise HubClientError(503, "无法连接 DayDayOS Hub 服务，已保持本地离线模式。", code="offline") from exc


def _authed_raw(
    method: str,
    path: str,
    *,
    endpoint: Optional[str] = None,
    data: Optional[bytes] = None,
    content_type: Optional[str] = None,
) -> bytes:
    entry = _active_provider_entry(endpoint)
    if not entry or not entry.get("access_token"):
        raise HubClientError(401, "尚未登录 DayDayOS Hub。", code="unauthenticated")
    url = f"{entry['endpoint']}{path}"
    headers = {"Authorization": f"Bearer {entry['access_token']}"}
    if content_type:
        headers["Content-Type"] = content_type
    try:
        raw, _ = _http_raw(method, url, data=data, headers=headers)
        return raw
    except HubClientError as exc:
        if exc.status == 401 and entry.get("refresh_token"):
            refreshed = _refresh_entry(entry)
            headers["Authorization"] = f"Bearer {refreshed['access_token']}"
            raw, _ = _http_raw(method, url, data=data, headers=headers)
            return raw
        raise


def _skills_root() -> Path:
    override = os.environ.get("DAYDAYOS_HUB_SKILLS_DIR", "").strip()
    return Path(override).expanduser().resolve() if override else (Path.home() / ".agents" / "skills").resolve()


def _hermes_home() -> Path:
    override = os.environ.get("HERMES_HOME", "").strip()
    return Path(override).expanduser().resolve() if override else (Path.home() / ".hermes").resolve()


def _profile_dir_for(profile_name: str) -> Path:
    clean = (profile_name or "").strip()
    if not clean or "/" in clean or "\\" in clean or clean in {".", ".."}:
        raise HubClientError(400, f"无效的 profile 名称：{profile_name!r}", code="invalid_profile")
    home = _hermes_home()
    return home if clean == "default" else (home / "profiles" / clean)


def _read_yaml_dict(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    raw = path.read_text(encoding="utf-8-sig")
    try:
        import yaml  # type: ignore[import-not-found]

        loaded = yaml.safe_load(raw)
        if isinstance(loaded, dict):
            return loaded
        return {}
    except Exception as exc:
        raise HubClientError(400, f"YAML 解析失败（{path.name}）：{exc}", code="invalid_yaml") from exc


def _write_yaml_dict(path: Path, data: dict[str, Any]) -> None:
    import yaml  # type: ignore[import-not-found]

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f"{path.suffix}.{os.getpid()}.tmp")
    tmp.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False), encoding="utf-8")
    tmp.replace(path)


def _update_profile_config_hub_skill(
    profile_dir: Path,
    *,
    asset_id: str,
    hub_id: str,
    name: str,
    mount_name: str,
) -> bool:
    cfg_path = profile_dir / "config.yaml"
    if not cfg_path.is_file():
        return False
    cfg = _read_yaml_dict(cfg_path)
    hub_block = cfg.get("daydayos-hub")
    has_id = (isinstance(hub_block, dict) and bool(hub_block.get("id"))) or bool(cfg.get("daydayos-hub.id"))
    if not has_id:
        return False
    if not isinstance(hub_block, dict):
        hub_block = {"id": str(cfg.pop("daydayos-hub.id"))}
    for bad in _FORBIDDEN_CONFIG_KEYS:
        hub_block.pop(bad, None)
    skills = list(hub_block.get("skills") or [])
    entry = {"asset_id": asset_id, "hub_id": hub_id, "name": name, "mount_name": mount_name}
    replaced = False
    for idx, item in enumerate(skills):
        if isinstance(item, dict) and (item.get("asset_id") == asset_id or item.get("mount_name") == mount_name):
            skills[idx] = entry
            replaced = True
            break
    if not replaced:
        skills.append(entry)
    hub_block["skills"] = skills
    cfg["daydayos-hub"] = hub_block
    _write_yaml_dict(cfg_path, cfg)
    return True


def _write_profile_config_hub_id(
    profile_dir: Path,
    *,
    asset_id: str,
    hub_id: str = "",
    version: str = "",
    content_hash: str = "",
) -> Path:
    cfg_path = profile_dir / "config.yaml"
    cfg = _read_yaml_dict(cfg_path) if cfg_path.is_file() else {}
    existing = cfg.get("daydayos-hub")
    block = dict(existing) if isinstance(existing, dict) else {}
    cfg.pop("daydayos-hub.id", None)
    for bad in _FORBIDDEN_CONFIG_KEYS:
        block.pop(bad, None)
    block["id"] = asset_id
    if hub_id:
        block["hub_id"] = hub_id
    if version:
        block["version"] = version
    if content_hash:
        block["content_hash"] = content_hash
    cfg["daydayos-hub"] = block
    _write_yaml_dict(cfg_path, cfg)
    return cfg_path


def _is_private_archive_path(parts: tuple[str, ...]) -> bool:
    if not parts or any(p in {"", ".", ".."} for p in parts):
        return True
    if any(p in _PRIVATE_PROFILE_DIRS for p in parts):
        return True
    name = parts[-1]
    low = name.lower()
    if name in _PRIVATE_PROFILE_FILES or low == ".env" or low.startswith(".env."):
        return True
    if low.startswith("state.db") or low.endswith((".pem", ".key")) or "id_rsa" in low:
        return True
    return False


def _safe_extract_asset_zip(data: bytes, dest_dir: Path, *, reject_private: bool = True, preserve_existing_private: bool = False) -> list[str]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise HubClientError(400, f"无效的 ZIP 资产包：{exc}", code="invalid_zip") from exc
    resolved_dest = dest_dir.resolve()
    planned: list[tuple[zipfile.ZipInfo, Path, str]] = []
    with zf:
        for info in zf.infolist():
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise HubClientError(400, f"资产包不允许包含软链：{info.filename}", code="unsafe_zip")
            raw_name = info.filename.replace("\\", "/")
            if raw_name.startswith("/") or re.match(r"^[A-Za-z]:", raw_name):
                raise HubClientError(400, f"资产包包含非法绝对路径：{info.filename}", code="unsafe_zip")
            parts = tuple(p for p in raw_name.split("/") if p)
            if not parts:
                continue
            if any(p in {".", ".."} for p in parts):
                raise HubClientError(400, f"资产包包含路径穿越：{info.filename}", code="unsafe_zip")
            if info.is_dir():
                continue
            if reject_private and _is_private_archive_path(parts):
                raise HubClientError(400, f"资产包包含禁止的私密/凭据路径：{info.filename}", code="unsafe_zip")
            target = (resolved_dest / Path(*parts)).resolve()
            if not target.is_relative_to(resolved_dest):
                raise HubClientError(400, f"资产包路径越界：{info.filename}", code="unsafe_zip")
            planned.append((info, target, "/".join(parts)))
        if not planned:
            raise HubClientError(400, "资产包为空。", code="empty_zip")
        resolved_dest.mkdir(parents=True, exist_ok=True)
        extracted: list[str] = []
        for info, target, rel in planned:
            if preserve_existing_private and target.exists() and _is_private_archive_path(tuple(rel.split("/"))):
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zf.read(info))
            extracted.append(rel)
        return extracted


# --- Hub members, subscribers & assets ----------------------------------------

def list_members(hub_id: str) -> list[dict[str, Any]]:
    return _authed_request("GET", f"/api/v1/hubs/{_quote_seg(hub_id)}/members")


def add_member(hub_id: str, username: str, role: str = "contributor") -> dict[str, Any]:
    return _authed_request(
        "POST",
        f"/api/v1/hubs/{_quote_seg(hub_id)}/members",
        body={"username": username.strip(), "role": role},
    )


def remove_member(hub_id: str, user_id: str) -> dict[str, Any]:
    return _authed_request("DELETE", f"/api/v1/hubs/{_quote_seg(hub_id)}/members/{_quote_seg(user_id)}")


def list_subscribers(hub_id: str) -> list[dict[str, Any]]:
    return _authed_request("GET", f"/api/v1/hubs/{_quote_seg(hub_id)}/subscribers")


def approve_subscriber(hub_id: str, user_id: str) -> dict[str, Any]:
    return _authed_request("POST", f"/api/v1/hubs/{_quote_seg(hub_id)}/subscribers/{_quote_seg(user_id)}/approve")


def reject_subscriber(hub_id: str, user_id: str) -> dict[str, Any]:
    return _authed_request("POST", f"/api/v1/hubs/{_quote_seg(hub_id)}/subscribers/{_quote_seg(user_id)}/reject")


def get_asset(asset_id: str) -> dict[str, Any]:
    return _authed_request("GET", f"/api/v1/assets/{_quote_seg(asset_id)}")


def search_kb(asset_id: str, query: str, top_k: int = 5) -> dict[str, Any]:
    return _authed_request(
        "POST",
        f"/api/v1/assets/{_quote_seg(asset_id)}/kb/search",
        body={"query": query, "top_k": max(1, min(int(top_k), 20))},
    )


def install_asset(
    asset_id: str,
    *,
    target_profile: Optional[str] = None,
    folder: Optional[str] = None,
    target_dir: Optional[str] = None,
    hub_name: Optional[str] = None,
    version: Optional[str] = None,
) -> dict[str, Any]:
    asset = get_asset(asset_id)
    kind = str(asset.get("kind") or "")
    hub_info = asset.get("hub") if isinstance(asset.get("hub"), dict) else {}
    safe_hub = _sanitize_seg(hub_name or hub_info.get("slug") or asset.get("hub_id") or "remote", "remote")
    safe_name = _sanitize_seg(str(asset.get("name") or asset_id), asset_id)
    safe_folder = "/".join(_sanitize_seg(seg) for seg in (folder if folder is not None else str(asset.get("folder") or "")).strip("/").split("/") if seg.strip())
    q = f"?{urllib.parse.urlencode({'version': version})}" if version else ""
    pkg_bytes = _authed_raw("GET", f"/api/v1/assets/{_quote_seg(asset_id)}/download{q}")

    if kind == "skill":
        base = _skills_root() / safe_hub
        dest = (base / safe_folder / safe_name) if safe_folder else (base / safe_name)
        dest.parent.mkdir(parents=True, exist_ok=True)
        stage = dest.parent / f".{safe_name}.{os.getpid()}.staging"
        if stage.exists():
            shutil.rmtree(stage)
        try:
            _safe_extract_asset_zip(pkg_bytes, stage, reject_private=True)
            meta_file = stage / "daydayos-hub.json"
            existing_meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.is_file() else {}
            merged_meta = {
                **existing_meta,
                "schema_version": 1,
                "asset_id": asset_id,
                "kind": "skill",
                "hub_id": asset.get("hub_id", ""),
                "folder": safe_folder,
                "name": safe_name,
                "version": version or asset.get("current_version") or existing_meta.get("version") or "0.1.0",
                "content_hash": asset.get("content_hash") or existing_meta.get("content_hash") or "",
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            meta_file.write_text(json.dumps(merged_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            if dest.exists() or dest.is_symlink():
                if dest.is_symlink():
                    dest.unlink()
                else:
                    shutil.rmtree(dest)
            stage.replace(dest)
            _REMOTE_ASSET_CACHE.clear()
        finally:
            if stage.exists():
                shutil.rmtree(stage, ignore_errors=True)

        symlink_path: Optional[str] = None
        manifest_updated = False
        if target_profile and target_profile.strip():
            prof_dir = _profile_dir_for(target_profile.strip())
            skills_dir = prof_dir / "skills"
            skills_dir.mkdir(parents=True, exist_ok=True)
            link_path = skills_dir / safe_name
            if link_path.exists() and not link_path.is_symlink():
                raise HubClientError(409, f"目标位置已存在真实目录（非软链），已拒绝覆盖：{link_path}", code="dir_exists")
            if link_path.is_symlink():
                if link_path.resolve() != dest.resolve():
                    link_path.unlink()
                    os.symlink(str(dest.resolve()), str(link_path))
            else:
                os.symlink(str(dest.resolve()), str(link_path))
            symlink_path = str(link_path)
            manifest_updated = _update_profile_config_hub_skill(
                prof_dir,
                asset_id=asset_id,
                hub_id=str(asset.get("hub_id") or ""),
                name=safe_name,
                mount_name=safe_name,
            )
        return {
            "installed": True,
            "kind": "skill",
            "asset_id": asset_id,
            "name": safe_name,
            "store_path": str(dest),
            "meta_path": str(dest / "daydayos-hub.json"),
            "symlink_path": symlink_path,
            "manifest_updated": manifest_updated,
        }

    if kind == "profile":
        if not target_profile or not target_profile.strip():
            raise HubClientError(400, "安装 Partner/Profile 需要指定 target_profile。", code="missing_target")
        clean_prof = target_profile.strip()
        if clean_prof == "default":
            raise HubClientError(400, "为安全起见，不支持用远程 Profile 覆盖 default。", code="invalid_profile")
        prof_dir = _profile_dir_for(clean_prof)
        prof_dir.mkdir(parents=True, exist_ok=True)
        existing_cfg = _read_yaml_dict(prof_dir / "config.yaml") if (prof_dir / "config.yaml").is_file() else None
        _safe_extract_asset_zip(pkg_bytes, prof_dir, reject_private=True, preserve_existing_private=True)
        if existing_cfg is not None:
            _write_yaml_dict(prof_dir / "config.yaml", existing_cfg)
        cfg_path = _write_profile_config_hub_id(
            prof_dir,
            asset_id=asset_id,
            hub_id=str(asset.get("hub_id") or ""),
            version=str(version or asset.get("current_version") or ""),
            content_hash=str(asset.get("content_hash") or ""),
        )
        _REMOTE_ASSET_CACHE.clear()
        return {
            "installed": True,
            "kind": "profile",
            "asset_id": asset_id,
            "name": safe_name,
            "profile_dir": str(prof_dir),
            "config_path": str(cfg_path),
        }

    if kind == "template":
        if not target_dir or not target_dir.strip():
            raise HubClientError(400, "导出模板需要指定 target_dir。", code="missing_target")
        dest = Path(target_dir).expanduser().resolve()
        if dest in {Path("/"), Path.home().resolve()}:
            raise HubClientError(400, "拒绝向根目录或用户主目录直接解包模板。", code="unsafe_target")
        files = _safe_extract_asset_zip(pkg_bytes, dest, reject_private=True)
        return {
            "installed": True,
            "kind": "template",
            "asset_id": asset_id,
            "name": safe_name,
            "target_dir": str(dest),
            "files_count": len(files),
        }

    if kind == "kb":
        dest = _hub_home() / "kb" / safe_hub / safe_name
        files = _safe_extract_asset_zip(pkg_bytes, dest, reject_private=True)
        return {
            "installed": True,
            "kind": "kb",
            "asset_id": asset_id,
            "name": safe_name,
            "path": str(dest),
            "files_count": len(files),
        }

    raise HubClientError(400, f"暂不支持安装该类型资产：{kind}", code="unsupported_kind")


# --- Project files, soft locks, review comments & two-way sync engine ---------

def _project_binding_required(project_root: Path) -> dict[str, Any]:
    binding = read_project_binding(project_root)
    if binding is None:
        raise HubClientError(404, "当前项目尚未绑定 DayDayOS Hub（缺少 .daydayos-hub.yaml）。", code="not_bound")
    return binding


def _is_ignored_path(rel_path: str, patterns: list[str]) -> bool:
    norm = rel_path.replace("\\", "/").strip("/")
    if not norm:
        return True
    parts = [p for p in norm.split("/") if p]
    if any(p in {".", ".."} for p in parts) or any(p in _IGNORED_PARTS for p in parts):
        return True
    name = parts[-1]
    if name in _IGNORED_NAMES or name in _IGNORED_FILES:
        return True
    if name.startswith("~$") or name.startswith(".env.") or name.endswith(".tmp") or name.endswith(".swp"):
        return True
    for pat in patterns:
        raw_pat = str(pat or "").strip().replace("\\", "/")
        if not raw_pat:
            continue
        if raw_pat.endswith("/**") and (norm == raw_pat[:-3] or norm.startswith(raw_pat[:-2])):
            return True
        if fnmatch.fnmatch(norm, raw_pat) or fnmatch.fnmatch(name, raw_pat):
            return True
    return False


def _file_kind_for(rel_path: str) -> str:
    return "collab_text" if Path(rel_path).suffix.lower() in COLLAB_TEXT_SUFFIXES else "binary"


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _extract_doc_id_from_md(data: bytes) -> Optional[str]:
    try:
        text = data.decode("utf-8-sig")
    except Exception:
        return None
    if not text.startswith("---"):
        return None
    end = text.find("\n---", 3)
    if end < 0:
        return None
    m = _FRONTMATTER_ID_RE.search(text[3:end])
    if not m:
        return None
    val = _strip_quotes(m.group(1))
    return val if re.match(r"^[A-Za-z0-9_-]{6,64}$", val) else None


def _scan_local_project(project_root: Path, patterns: list[str]) -> dict[str, tuple[Path, str, int]]:
    found: dict[str, tuple[Path, str, int]] = {}
    root = project_root.resolve()
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in _IGNORED_PARTS)
        for fname in sorted(filenames):
            full = Path(dirpath) / fname
            if full.is_symlink() or not full.is_file():
                continue
            rel = full.relative_to(root).as_posix()
            if _is_ignored_path(rel, patterns):
                continue
            raw = full.read_bytes()
            found[rel] = (full, _sha256_bytes(raw), len(raw))
    return found


def _load_sync_state(project_root: Path) -> dict[str, Any]:
    path = project_root / SYNC_STATE_REL
    if not path.is_file():
        return {"files": {}, "last_sync_at": 0}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("files"), dict):
            return {"files": dict(data["files"]), "last_sync_at": int(data.get("last_sync_at") or 0)}
    except Exception:
        pass
    return {"files": {}, "last_sync_at": 0}


def _save_sync_state(project_root: Path, state: dict[str, Any]) -> None:
    path = project_root / SYNC_STATE_REL
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(f".{target.name}.{os.getpid()}.tmp")
    tmp.write_bytes(data)
    tmp.replace(target)


def _upload_file_to_hub(
    binding: dict[str, Any],
    rel_path: str,
    full_path: Path,
    sha256: str,
    byte_size: int,
    *,
    expected_version: Optional[int] = None,
) -> dict[str, Any]:
    endpoint = binding["endpoint"]
    safe_prj = _quote_seg(binding["project_id"])
    kind = _file_kind_for(rel_path)
    mime = mimetypes.guess_type(rel_path)[0] or ("text/markdown" if rel_path.lower().endswith((".md", ".markdown")) else "application/octet-stream")
    raw = full_path.read_bytes()
    doc_id = _extract_doc_id_from_md(raw) if rel_path.lower().endswith((".md", ".markdown")) else None
    init_body: dict[str, Any] = {
        "path": rel_path,
        "kind": kind,
        "sha256": sha256,
        "byte_size": byte_size,
        "mime": mime,
        "doc_id": doc_id,
    }
    if expected_version is not None:
        init_body["expected_version"] = expected_version
    init = _authed_request("POST", f"/api/v1/projects/{safe_prj}/files/upload-init", endpoint=endpoint, body=init_body)
    if not init.get("already_stored"):
        upload_url = init.get("upload_url")
        if upload_url:
            # Never forward Hub Bearer token to external presigned object-storage URLs.
            _http_raw("PUT", str(upload_url), data=raw, headers={"Content-Type": mime})
        else:
            fallback = init.get("fallback_upload_path") or f"/api/v1/projects/{safe_prj}/blobs/{sha256}"
            _authed_raw("PUT", str(fallback), endpoint=endpoint, data=raw, content_type=mime)
    commit_body = dict(init_body)
    return _authed_request("POST", f"/api/v1/projects/{safe_prj}/files/commit", endpoint=endpoint, body=commit_body)


def _download_file_from_hub(binding: dict[str, Any], file_id: str, expected_sha: str) -> bytes:
    endpoint = binding["endpoint"]
    safe_prj = _quote_seg(binding["project_id"])
    info = _authed_request("GET", f"/api/v1/projects/{safe_prj}/files/{_quote_seg(file_id)}/download", endpoint=endpoint)
    download_url = info.get("download_url")
    if download_url:
        raw, _ = _http_raw("GET", str(download_url))
    else:
        fallback = info.get("fallback_download_path")
        if not fallback:
            raise HubClientError(404, f"远端文件缺少可下载对象：{file_id}", code="missing_blob")
        raw = _authed_raw("GET", str(fallback), endpoint=endpoint)
    clean_expected = (expected_sha or "").lower().removeprefix("sha256:")
    if clean_expected and _sha256_bytes(raw) != clean_expected:
        raise HubClientError(502, "下载文件 SHA-256 校验失败，已放弃覆盖本地文件。", code="checksum_mismatch")
    return raw


def _move_to_sync_trash(project_root: Path, rel_path: str, ts: int) -> None:
    src = (project_root / rel_path).resolve()
    root = project_root.resolve()
    if not src.is_file() or not src.is_relative_to(root):
        return
    dst = (root / SYNC_TRASH_REL / str(ts) / rel_path).resolve()
    dst.parent.mkdir(parents=True, exist_ok=True)
    src.replace(dst)


def _project_role_info(binding: dict[str, Any]) -> tuple[Optional[str], Optional[str]]:
    try:
        projects = _authed_request("GET", f"/api/v1/hubs/{_quote_seg(binding['hub_id'])}/projects", endpoint=binding["endpoint"])
        if isinstance(projects, list):
            for p in projects:
                if p.get("project_id") == binding["project_id"] or p.get("asset_id") == binding["project_id"]:
                    return str(p.get("role") or ""), str(p.get("access_mode") or "")
    except HubClientError:
        pass
    return None, None


def list_project_files(project_root: Path) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    safe_prj = _quote_seg(binding["project_id"])
    try:
        files = _authed_request("GET", f"/api/v1/projects/{safe_prj}/files", endpoint=binding["endpoint"])
        role, access_mode = _project_role_info(binding)
        return {"files": files, "offline": False, "role": role, "access_mode": access_mode}
    except HubClientError as exc:
        if exc.code == "offline":
            return {"files": [], "offline": True, "error": exc.message}
        raise


def get_file_lock(project_root: Path, file_id: str) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    return _authed_request(
        "GET",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/lock",
        endpoint=binding["endpoint"],
    )


def acquire_file_lock(project_root: Path, file_id: str, *, ttl_seconds: int = 900, force: bool = False) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    return _authed_request(
        "POST",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/lock",
        endpoint=binding["endpoint"],
        body={"ttl_seconds": max(30, min(int(ttl_seconds), 3600)), "force": bool(force)},
    )


def release_file_lock(project_root: Path, file_id: str, *, force: bool = False) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    q = "?force=true" if force else ""
    return _authed_request(
        "DELETE",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/lock{q}",
        endpoint=binding["endpoint"],
    )


def list_file_comments(project_root: Path, file_id: str) -> list[dict[str, Any]]:
    binding = _project_binding_required(project_root)
    return _authed_request(
        "GET",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/comments",
        endpoint=binding["endpoint"],
    )


def create_file_comment(
    project_root: Path,
    file_id: str,
    body: str,
    *,
    anchor: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    return _authed_request(
        "POST",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/comments",
        endpoint=binding["endpoint"],
        body={"body": body, "anchor": dict(anchor or {})},
    )


def update_file_comment(
    project_root: Path,
    file_id: str,
    comment_id: str,
    *,
    resolved: Optional[bool] = None,
    body: Optional[str] = None,
) -> dict[str, Any]:
    binding = _project_binding_required(project_root)
    payload: dict[str, Any] = {}
    if resolved is not None:
        payload["resolved"] = bool(resolved)
    if body is not None:
        payload["body"] = body
    return _authed_request(
        "PATCH",
        f"/api/v1/projects/{_quote_seg(binding['project_id'])}/files/{_quote_seg(file_id)}/comments/{_quote_seg(comment_id)}",
        endpoint=binding["endpoint"],
        body=payload,
    )


def _fetch_remote_state(binding: dict[str, Any], since: int) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], int]:
    safe_prj = _quote_seg(binding["project_id"])
    rows = _authed_request("GET", f"/api/v1/projects/{safe_prj}/files", endpoint=binding["endpoint"])
    live: dict[str, dict[str, Any]] = {str(r["path"]): r for r in (rows or []) if not r.get("deleted_at")}
    deleted: dict[str, dict[str, Any]] = {}
    server_time = int(time.time())
    if since >= 0:
        try:
            diff = _authed_request(
                "GET",
                f"/api/v1/projects/{safe_prj}/files/changes?since={since}&include_deleted=true",
                endpoint=binding["endpoint"],
            )
            server_time = int(diff.get("server_time") or server_time)
            for item in diff.get("changes") or []:
                p = str(item.get("path") or "")
                if item.get("deleted_at") and p not in live:
                    deleted[p] = item
        except HubClientError as exc:
            if exc.status not in {404, 405}:
                raise
    return live, deleted, server_time


def _record_base(base_files: dict[str, Any], meta: dict[str, Any]) -> None:
    base_files[str(meta["path"])] = {
        "file_id": meta["file_id"],
        "version": int(meta.get("version") or 1),
        "sha256": str(meta.get("sha256") or ""),
        "updated_at": int(meta.get("updated_at") or 0),
        "kind": str(meta.get("kind") or "binary"),
    }


def sync_project(project_root: Path, *, direction: str = "bidirectional") -> dict[str, Any]:
    if direction not in {"bidirectional", "push", "pull"}:
        raise HubClientError(400, "direction 仅支持 bidirectional、push 或 pull。", code="invalid_direction")
    binding = _project_binding_required(project_root)
    now = int(time.time())
    result: dict[str, Any] = {
        "status": "ok",
        "offline": False,
        "uploaded": [],
        "downloaded": [],
        "deletedRemote": [],
        "deletedLocal": [],
        "conflicts": [],
        "skipped": [],
        "errors": [],
        "syncedAt": now,
    }
    try:
        state = _load_sync_state(project_root)
        base_files: dict[str, dict[str, Any]] = dict(state["files"])
        remote_live, remote_deleted, server_time = _fetch_remote_state(binding, int(state.get("last_sync_at") or 0))
        role, access_mode = _project_role_info(binding)
        result["role"] = role
        result["access_mode"] = access_mode
    except HubClientError as exc:
        if exc.code == "offline":
            return {**result, "status": "offline", "offline": True, "error": exc.message}
        raise

    patterns = list(binding.get("ignore") or [])
    local_files = _scan_local_project(project_root, patterns)
    safe_prj = _quote_seg(binding["project_id"])
    readonly_hit = access_mode == "read"
    allow_push = direction in {"bidirectional", "push"}
    allow_pull = direction in {"bidirectional", "pull"}
    all_paths = sorted(set(local_files) | set(remote_live) | set(base_files) | set(remote_deleted))

    for rel in all_paths:
        if _is_ignored_path(rel, patterns):
            continue
        loc = local_files.get(rel)
        rem = remote_live.get(rel)
        base = base_files.get(rel)
        rem_del = remote_deleted.get(rel)
        loc_sha = loc[1] if loc else None
        rem_sha = str(rem.get("sha256") or "") if rem else None
        rem_ver = int(rem.get("version") or 1) if rem else None
        rem_has_blob = bool(rem and (rem.get("kind") == "binary" or rem.get("object_key")))

        try:
            # 1) Already identical content.
            if loc and rem and loc_sha == rem_sha:
                _record_base(base_files, rem)
                continue

            # 2) Local deleted while remote exists.
            if not loc and rem:
                if base and base.get("version") == rem_ver and allow_push:
                    if readonly_hit:
                        result["skipped"].append(rel)
                        continue
                    try:
                        _authed_request(
                            "DELETE",
                            f"/api/v1/projects/{safe_prj}/files/{_quote_seg(rem['file_id'])}",
                            endpoint=binding["endpoint"],
                        )
                        base_files.pop(rel, None)
                        result["deletedRemote"].append(rel)
                    except HubClientError as exc:
                        if exc.status == 403:
                            readonly_hit = True
                            result["skipped"].append(rel)
                        elif exc.status in {404, 405}:
                            result["skipped"].append(rel)
                        else:
                            raise
                elif allow_pull and rem_has_blob:
                    data = _download_file_from_hub(binding, rem["file_id"], rem_sha or "")
                    _atomic_write_bytes(project_root / rel, data)
                    _record_base(base_files, rem)
                    result["downloaded"].append(rel)
                continue

            # 3) Remote deleted (tombstone or missing from live while in base).
            if loc and not rem and (rem_del or base):
                if base and base.get("sha256") == loc_sha:
                    if allow_pull:
                        _move_to_sync_trash(project_root, rel, now)
                        base_files.pop(rel, None)
                        result["deletedLocal"].append(rel)
                elif base:
                    # Remote deleted AND local modified: keep local and surface conflict.
                    result["conflicts"].append({"path": rel, "reason": "远端已删除，但本地有未同步修改，已保留本地文件"})
                elif allow_push:
                    if readonly_hit:
                        result["skipped"].append(rel)
                    else:
                        try:
                            res = _upload_file_to_hub(binding, rel, loc[0], loc[1], loc[2])
                            _record_base(base_files, res["file"])
                            result["uploaded"].append(rel)
                        except HubClientError as exc:
                            if exc.status == 403:
                                readonly_hit = True
                                result["skipped"].append(rel)
                            else:
                                raise
                continue

            # 4) New local file (not in remote or base).
            if loc and not rem and not base:
                if not allow_push:
                    continue
                if readonly_hit:
                    result["skipped"].append(rel)
                    continue
                try:
                    res = _upload_file_to_hub(binding, rel, loc[0], loc[1], loc[2])
                    _record_base(base_files, res["file"])
                    result["uploaded"].append(rel)
                except HubClientError as exc:
                    if exc.status == 403:
                        readonly_hit = True
                        result["skipped"].append(rel)
                    else:
                        raise
                continue

            # 5) Both local and remote exist with different hashes.
            if loc and rem:
                local_changed = base is None or base.get("sha256") != loc_sha
                remote_changed = base is None or base.get("version") != rem_ver
                if local_changed and not remote_changed:
                    if not allow_push:
                        continue
                    if readonly_hit:
                        result["skipped"].append(rel)
                        continue
                    try:
                        res = _upload_file_to_hub(binding, rel, loc[0], loc[1], loc[2], expected_version=rem_ver)
                        if res.get("status") == "conflict_copy":
                            copy_meta = res["file"]
                            result["conflicts"].append({"path": rel, "copyPath": copy_meta["path"], "reason": "并发修改冲突，已生成冲突副本"})
                            if allow_pull and rem_has_blob:
                                data = _download_file_from_hub(binding, rem["file_id"], rem_sha or "")
                                _atomic_write_bytes(project_root / rel, data)
                                _record_base(base_files, rem)
                                result["downloaded"].append(rel)
                            if copy_meta.get("object_key") or copy_meta.get("kind") == "binary":
                                copy_data = _download_file_from_hub(binding, copy_meta["file_id"], str(copy_meta.get("sha256") or ""))
                                _atomic_write_bytes(project_root / copy_meta["path"], copy_data)
                                _record_base(base_files, copy_meta)
                        else:
                            _record_base(base_files, res["file"])
                            result["uploaded"].append(rel)
                    except HubClientError as exc:
                        if exc.status == 403:
                            readonly_hit = True
                            result["skipped"].append(rel)
                        else:
                            raise
                elif remote_changed and not local_changed:
                    if allow_pull and rem_has_blob:
                        data = _download_file_from_hub(binding, rem["file_id"], rem_sha or "")
                        _atomic_write_bytes(project_root / rel, data)
                        _record_base(base_files, rem)
                        result["downloaded"].append(rel)
                else:
                    # Both sides modified (or unknown base): preserve remote original and create conflict copy!
                    if allow_push and not readonly_hit:
                        stale_ver = int(base.get("version") or 0) if base else max(0, rem_ver - 1)
                        try:
                            res = _upload_file_to_hub(binding, rel, loc[0], loc[1], loc[2], expected_version=stale_ver)
                            if res.get("status") == "conflict_copy":
                                copy_meta = res["file"]
                                result["conflicts"].append({"path": rel, "copyPath": copy_meta["path"], "reason": "双方均已修改，已保留远端原文件并创建冲突副本"})
                                if copy_meta.get("object_key") or copy_meta.get("kind") == "binary":
                                    copy_data = _download_file_from_hub(binding, copy_meta["file_id"], str(copy_meta.get("sha256") or ""))
                                    _atomic_write_bytes(project_root / copy_meta["path"], copy_data)
                                    _record_base(base_files, copy_meta)
                                if allow_pull and rem_has_blob:
                                    data = _download_file_from_hub(binding, rem["file_id"], rem_sha or "")
                                    _atomic_write_bytes(project_root / rel, data)
                                    _record_base(base_files, rem)
                                    result["downloaded"].append(rel)
                            else:
                                _record_base(base_files, res["file"])
                                result["uploaded"].append(rel)
                        except HubClientError as exc:
                            if exc.status == 403:
                                readonly_hit = True
                                result["skipped"].append(rel)
                                result["conflicts"].append({"path": rel, "reason": "只读权限无法上传冲突副本，已保留本地修改"})
                            else:
                                raise
                    else:
                        result["conflicts"].append({"path": rel, "reason": "双方均已修改（未推送），已保留本地文件"})
                continue

            # 6) Neither local nor remote exists anymore; prune stale base entry.
            if not loc and not rem and base:
                base_files.pop(rel, None)
        except HubClientError as exc:
            if exc.code == "offline":
                return {**result, "status": "offline", "offline": True, "error": exc.message}
            result["errors"].append({"path": rel, "message": exc.message})
        except OSError as exc:
            result["errors"].append({"path": rel, "message": str(exc)})

    state["files"] = base_files
    if allow_pull:
        state["last_sync_at"] = server_time
    _save_sync_state(project_root, state)
    result["syncedAt"] = server_time
    if result["errors"]:
        result["status"] = "partial"
    elif readonly_hit and allow_push and result["skipped"]:
        result["status"] = "readonly"
    return result


# --- Local Hub-managed profile & skill discovery + version check --------------

_REMOTE_ASSET_CACHE: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_REMOTE_ASSET_CACHE_TTL = 30.0
_SKILL_BOOKKEEPING = frozenset({
    ".hub", ".locks", ".bundled_manifest", ".curator_state",
    ".curator_ledger.jsonl", ".usage.json", ".usage.json.lock", "._dist_swap",
})


def _read_skill_hub_meta(skill_dir: Path) -> Optional[dict[str, Any]]:
    for name in ("daydayos-hub.json", ".daydayos-hub.json"):
        meta_file = skill_dir / name
        if meta_file.is_file():
            try:
                data = json.loads(meta_file.read_text(encoding="utf-8"))
                if isinstance(data, dict) and data.get("asset_id"):
                    return data
            except Exception:
                return None
    return None


def _extract_local_profile_hub_meta(profile_dir: Path) -> Optional[dict[str, Any]]:
    cfg_path = profile_dir / "config.yaml"
    if not cfg_path.is_file():
        return None
    try:
        cfg = _read_yaml_dict(cfg_path)
    except HubClientError:
        return None
    block = cfg.get("daydayos-hub")
    if isinstance(block, dict) and block.get("id"):
        return {
            "asset_id": str(block["id"]).strip(),
            "hub_id": str(block.get("hub_id") or "").strip(),
            "version": str(block.get("version") or "").strip(),
            "content_hash": str(block.get("content_hash") or "").strip(),
            "skills": list(block.get("skills") or []) if isinstance(block.get("skills"), list) else [],
        }
    dotted = cfg.get("daydayos-hub.id")
    if dotted:
        return {"asset_id": str(dotted).strip(), "hub_id": "", "version": "", "content_hash": "", "skills": []}
    return None


def _scan_profile_hub_skills(profile_dir: Path) -> dict[str, dict[str, Any]]:
    skills_dir = profile_dir / "skills"
    found: dict[str, dict[str, Any]] = {}
    if not skills_dir.is_dir():
        return found

    def _inspect_entry(entry: Path, mount_name: str) -> bool:
        try:
            is_sym = entry.is_symlink()
            resolved = entry.resolve() if is_sym else entry
        except OSError:
            return False
        if not resolved.is_dir():
            return False
        meta = _read_skill_hub_meta(resolved)
        if not meta:
            return False
        found[mount_name] = {
            "mount_name": mount_name,
            "asset_id": str(meta["asset_id"]),
            "hub_id": str(meta.get("hub_id") or ""),
            "folder": str(meta.get("folder") or ""),
            "name": str(meta.get("name") or entry.name),
            "local_version": str(meta.get("version") or ""),
            "local_hash": str(meta.get("content_hash") or ""),
            "symlinked": is_sym,
            "store_path": str(resolved),
        }
        return True

    for entry in sorted(skills_dir.iterdir(), key=lambda p: p.name):
        if entry.name in _SKILL_BOOKKEEPING or entry.name.startswith("."):
            continue
        if _inspect_entry(entry, entry.name):
            continue
        if entry.is_dir() and not entry.is_symlink() and not (entry / "SKILL.md").is_file():
            for sub in sorted(entry.iterdir(), key=lambda p: p.name):
                if sub.name.startswith("."):
                    continue
                _inspect_entry(sub, f"{entry.name}/{sub.name}")
    return found


def _cached_remote_asset(endpoint: str, asset_id: str, *, refresh: bool = False) -> Optional[dict[str, Any]]:
    now = time.monotonic()
    key = (endpoint, asset_id)
    if not refresh and key in _REMOTE_ASSET_CACHE:
        ts, cached = _REMOTE_ASSET_CACHE[key]
        if now - ts < _REMOTE_ASSET_CACHE_TTL:
            return cached
    detail = get_asset(asset_id)
    _REMOTE_ASSET_CACHE[key] = (now, detail)
    return detail


def _version_has_update(local_version: str, local_hash: str, remote: Optional[dict[str, Any]]) -> bool:
    if not remote:
        return False
    rem_ver = str(remote.get("current_version") or "").strip()
    rem_hash = str(remote.get("content_hash") or "").strip()
    if rem_ver and rem_ver != "0.0.0":
        if not local_version:
            return True
        if rem_ver != local_version:
            return True
    if rem_hash and local_hash and rem_hash != local_hash:
        return True
    return False


def _merge_remote_fields(entry: dict[str, Any], remote: Optional[dict[str, Any]], remote_error: Optional[str]) -> dict[str, Any]:
    versions = remote.get("versions") if (remote and isinstance(remote.get("versions"), list)) else []
    latest_changelog = str(versions[0].get("changelog") or "") if versions and isinstance(versions[0], dict) else ""
    rem_ver = str(remote.get("current_version") or "") if remote else None
    rem_rev = int(remote.get("revision") or 0) if remote else None
    rem_hash = str(remote.get("content_hash") or "") if remote else None
    hub_info = remote.get("hub") if (remote and isinstance(remote.get("hub"), dict)) else {}
    return {
        **entry,
        "remote_version": rem_ver or None,
        "remote_revision": rem_rev,
        "remote_hash": rem_hash or None,
        "hub_slug": str(hub_info.get("slug") or ""),
        "hub_display_name": str(hub_info.get("display_name") or ""),
        "changelog": latest_changelog,
        "remote_error": remote_error,
        "has_update": _version_has_update(str(entry.get("local_version") or ""), str(entry.get("local_hash") or ""), remote),
    }


def get_managed_status(
    *,
    check_remote: bool = True,
    profile: Optional[str] = None,
    refresh: bool = False,
) -> dict[str, Any]:
    session = get_auth_status()
    endpoint = str(session.get("endpoint") or "")
    logged_in = bool(session.get("loggedIn") and endpoint)
    home = _hermes_home()

    targets: list[tuple[str, Path]] = []
    if profile and profile.strip():
        clean = profile.strip()
        pdir = _profile_dir_for(clean)
        if pdir.is_dir():
            targets.append((clean, pdir))
    else:
        if home.is_dir():
            targets.append(("default", home))
        profiles_dir = home / "profiles"
        if profiles_dir.is_dir():
            for child in sorted(profiles_dir.iterdir(), key=lambda p: p.name):
                if child.name.startswith(".") or not child.is_dir():
                    continue
                targets.append((child.name, child))

    raw_profiles: dict[str, dict[str, Any]] = {}
    asset_ids: set[str] = set()
    for pname, pdir in targets:
        pmeta = _extract_local_profile_hub_meta(pdir)
        skills = _scan_profile_hub_skills(pdir)
        if not pmeta and not skills:
            continue
        if pmeta:
            asset_ids.add(pmeta["asset_id"])
        for sk in skills.values():
            asset_ids.add(sk["asset_id"])
        raw_profiles[pname] = {"meta": pmeta, "skills": skills}

    remote_map: dict[str, dict[str, Any]] = {}
    remote_errors: dict[str, str] = {}
    offline = False
    offline_error: Optional[str] = None
    checked_remote = False

    if check_remote and logged_in and asset_ids:
        checked_remote = True
        for aid in sorted(asset_ids):
            try:
                detail = _cached_remote_asset(endpoint, aid, refresh=refresh)
                if detail:
                    remote_map[aid] = detail
            except HubClientError as exc:
                if exc.code == "offline":
                    offline = True
                    offline_error = exc.message
                    break
                remote_errors[aid] = exc.message

    out_profiles: dict[str, dict[str, Any]] = {}
    for pname, info in raw_profiles.items():
        pmeta = info["meta"]
        if pmeta:
            p_base = {
                "profile": pname,
                "managed": True,
                "asset_id": pmeta["asset_id"],
                "hub_id": pmeta["hub_id"],
                "local_version": pmeta["version"],
                "local_hash": pmeta["content_hash"],
            }
            p_out = _merge_remote_fields(p_base, remote_map.get(pmeta["asset_id"]), remote_errors.get(pmeta["asset_id"]))
        else:
            p_out = {
                "profile": pname,
                "managed": False,
                "asset_id": None,
                "hub_id": "",
                "local_version": "",
                "remote_version": None,
                "remote_revision": None,
                "changelog": "",
                "has_update": False,
            }
        skills_out: dict[str, dict[str, Any]] = {}
        skill_updates: list[str] = []
        for mount_name, sk in info["skills"].items():
            merged = _merge_remote_fields(sk, remote_map.get(sk["asset_id"]), remote_errors.get(sk["asset_id"]))
            skills_out[mount_name] = merged
            if merged["has_update"]:
                skill_updates.append(mount_name)
        p_out["skills"] = skills_out
        p_out["skill_update_count"] = len(skill_updates)
        p_out["skill_updates"] = skill_updates
        out_profiles[pname] = p_out

    return {
        "loggedIn": logged_in,
        "offline": offline,
        "error": offline_error,
        "checkedRemote": checked_remote,
        "profiles": out_profiles,
    }


# --- Publish local profile / skill to Hub -------------------------------------

_EXCLUDED_PROFILE_PACK_DIRS = frozenset({
    "memories", "sessions", "plans", "workspace", "home", "backups", "logs",
    "cache", "sandboxes", "skills", "image_cache", "audio_cache", "document_cache",
    "browser_screenshots", "checkpoints", "browser-profiles", "browser-profile",
    ".git", "node_modules", "__pycache__", ".venv", "venv", ".pytest_cache",
})
_EXCLUDED_SKILL_PACK_DIRS = frozenset({".git", "node_modules", "__pycache__", ".pytest_cache", ".venv", "venv"})
_EXCLUDED_SKILL_PACK_FILES = frozenset({".DS_Store", "Thumbs.db", "desktop.ini", "auth.json"})
_SKILL_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)?$")


def _bump_patch_version(version: str) -> str:
    clean = (version or "").strip().lstrip("vV")
    m = re.match(r"^(\d+)\.(\d+)\.(\d+)(.*)$", clean)
    if m:
        return f"{int(m.group(1))}.{int(m.group(2))}.{int(m.group(3)) + 1}"
    return "0.1.1" if clean == "0.1.0" else "0.1.0"


def _extract_skill_description(skill_dir: Path) -> str:
    skill_md = skill_dir / "SKILL.md"
    if not skill_md.is_file():
        return ""
    try:
        text = skill_md.read_text(encoding="utf-8-sig")
    except Exception:
        return ""
    if not text.startswith("---"):
        return ""
    end = text.find("\n---", 3)
    if end < 0:
        return ""
    m = re.search(r"^description:[ \t]*([^\r\n]*)", text[3:end], re.MULTILINE)
    return _strip_quotes(m.group(1)) if m else ""


def _build_multipart_body(
    fields: dict[str, str],
    *,
    file_field: str = "file",
    filename: str = "package.zip",
    file_bytes: bytes = b"",
    content_type: str = "application/zip",
) -> tuple[bytes, str]:
    boundary = f"----DayDayOSHubUpload{os.getpid()}{int(time.time() * 1000)}"
    chunks: list[bytes] = []
    for key, val in fields.items():
        chunks.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{key}"\r\n\r\n'
            f"{val}\r\n".encode("utf-8")
        )
    chunks.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
        + file_bytes
        + b"\r\n"
        + f"--{boundary}--\r\n".encode("utf-8")
    )
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _build_profile_package_zip(profile_dir: Path, *, asset_id: str, hub_id: str, version: str) -> bytes:
    import yaml  # type: ignore[import-not-found]

    buf = io.BytesIO()
    packed_files = 0
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(profile_dir, followlinks=False):
            rel_dir = Path(dirpath).relative_to(profile_dir)
            if rel_dir == Path("."):
                dirnames[:] = sorted(d for d in dirnames if d not in _EXCLUDED_PROFILE_PACK_DIRS)
            else:
                dirnames[:] = sorted(d for d in dirnames if d not in {".git", "__pycache__", "node_modules", ".pytest_cache"})
            for fname in sorted(filenames):
                if fname == "config.yaml" and rel_dir == Path("."):
                    continue
                if fname.endswith((".sock", ".tmp", ".swp", ".pyc", ".pyo", ".pem", ".key")) or fname in {".DS_Store", "Thumbs.db"}:
                    continue
                rel_parts = (*rel_dir.parts, fname) if rel_dir != Path(".") else (fname,)
                if _is_private_archive_path(rel_parts):
                    continue
                full = Path(dirpath) / fname
                if full.is_symlink() or not full.is_file():
                    continue
                zf.writestr("/".join(rel_parts), full.read_bytes())
                packed_files += 1

        cfg_path = profile_dir / "config.yaml"
        cfg = _read_yaml_dict(cfg_path) if cfg_path.is_file() else {}
        existing = cfg.get("daydayos-hub")
        hub_block = dict(existing) if isinstance(existing, dict) else {}
        cfg.pop("daydayos-hub.id", None)
        for bad in _FORBIDDEN_CONFIG_KEYS:
            hub_block.pop(bad, None)
        hub_block["id"] = asset_id
        hub_block["hub_id"] = hub_id
        hub_block["version"] = version
        # Sync linked managed skills manifest so new machines can restore symlinks via dh.
        linked = _scan_profile_hub_skills(profile_dir)
        if linked:
            hub_block["skills"] = [
                {
                    "asset_id": sk["asset_id"],
                    "hub_id": sk["hub_id"],
                    "name": sk["name"],
                    "mount_name": mount_name,
                }
                for mount_name, sk in sorted(linked.items())
            ]
        cfg["daydayos-hub"] = hub_block
        zf.writestr("config.yaml", yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False).encode("utf-8"))
        packed_files += 1
    if packed_files == 0:
        raise HubClientError(400, "Profile 目录没有可打包的内容。", code="empty_package")
    return buf.getvalue()


def _build_skill_package_zip(skill_dir: Path, meta: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(skill_dir, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if d not in _EXCLUDED_SKILL_PACK_DIRS)
            rel_dir = Path(dirpath).relative_to(skill_dir)
            for fname in sorted(filenames):
                if fname in {"daydayos-hub.json", ".daydayos-hub.json"} and rel_dir == Path("."):
                    continue
                if fname in _EXCLUDED_SKILL_PACK_FILES or fname.endswith((".tmp", ".swp", ".pyc", ".pyo", ".pem", ".key")):
                    continue
                low = fname.lower()
                if low == ".env" or low.startswith(".env.") or "id_rsa" in low:
                    continue
                full = Path(dirpath) / fname
                if full.is_symlink() or not full.is_file():
                    continue
                rel_parts = (*rel_dir.parts, fname) if rel_dir != Path(".") else (fname,)
                zf.writestr("/".join(rel_parts), full.read_bytes())
        zf.writestr("daydayos-hub.json", (json.dumps(meta, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    return buf.getvalue()


def publish_profile_to_hub(
    profile_name: str,
    *,
    hub_id: Optional[str] = None,
    name: Optional[str] = None,
    description: Optional[str] = None,
    version: Optional[str] = None,
    changelog: str = "",
) -> dict[str, Any]:
    session = get_auth_status()
    if not session["loggedIn"]:
        raise HubClientError(401, "尚未登录 DayDayOS Hub，请先在左侧 Hub 页面登录。", code="unauthenticated")
    prof_dir = _profile_dir_for(profile_name)
    if not prof_dir.is_dir():
        raise HubClientError(404, f"未找到本地 BOT profile：{profile_name}", code="profile_not_found")
    local_meta = _extract_local_profile_hub_meta(prof_dir) or {}
    target_hub_id = (hub_id or local_meta.get("hub_id") or "").strip()
    if not target_hub_id:
        raise HubClientError(400, "尚未绑定 Hub，请先选择或新建一个 Hub。", code="hub_required")

    asset_id = str(local_meta.get("asset_id") or "").strip()
    created = False
    if not asset_id:
        res = _authed_request(
            "POST",
            f"/api/v1/hubs/{_quote_seg(target_hub_id)}/assets",
            body={
                "kind": "profile",
                "name": (name or profile_name).strip(),
                "folder": "",
                "description": (description or "").strip(),
            },
        )
        asset_id = str(res["asset_id"])
        created = True
        # Bind locally immediately after creation so a later upload failure
        # never orphans the remote asset or creates duplicates on retry.
        _write_profile_config_hub_id(
            prof_dir,
            asset_id=asset_id,
            hub_id=target_hub_id,
            version=str(local_meta.get("version") or "0.0.0"),
            content_hash=str(local_meta.get("content_hash") or ""),
        )

    prev_ver = str(local_meta.get("version") or "").strip()
    next_ver = (version or "").strip() or (_bump_patch_version(prev_ver) if prev_ver and not created else "0.1.0")
    pkg = _build_profile_package_zip(prof_dir, asset_id=asset_id, hub_id=target_hub_id, version=next_ver)
    body, ctype = _build_multipart_body(
        {"version": next_ver, "changelog": (changelog or "").strip()},
        filename=f"{_sanitize_seg(profile_name, 'profile')}-{next_ver}.zip",
        file_bytes=pkg,
    )
    raw = _authed_raw("POST", f"/api/v1/assets/{_quote_seg(asset_id)}/versions", data=body, content_type=ctype)
    uploaded = json.loads(raw.decode("utf-8"))
    cfg_path = _write_profile_config_hub_id(
        prof_dir,
        asset_id=asset_id,
        hub_id=target_hub_id,
        version=next_ver,
        content_hash=str(uploaded.get("content_hash") or ""),
    )
    _REMOTE_ASSET_CACHE.clear()
    return {
        "published": True,
        "kind": "profile",
        "created": created,
        "asset_id": asset_id,
        "hub_id": target_hub_id,
        "version": next_ver,
        "revision": int(uploaded.get("revision") or 1),
        "content_hash": str(uploaded.get("content_hash") or ""),
        "config_path": str(cfg_path),
    }


def _resolve_profile_skill_dir(profile_dir: Path, skill_name: str) -> Path:
    clean = (skill_name or "").replace("\\", "/").strip("/")
    if not clean or not _SKILL_NAME_RE.match(clean) or any(p in {".", ".."} for p in clean.split("/")):
        raise HubClientError(400, f"无效的技能路径：{skill_name!r}", code="invalid_skill")
    candidate = profile_dir / "skills" / clean
    if not candidate.exists() and not candidate.is_symlink():
        raise HubClientError(404, f"未找到技能目录：{clean}", code="skill_not_found")
    resolved = candidate.resolve() if candidate.is_symlink() else candidate.resolve()
    if not resolved.is_dir():
        raise HubClientError(404, f"技能目标目录不可用：{clean}", code="skill_not_found")
    if not (resolved / "SKILL.md").is_file():
        raise HubClientError(400, f"技能目录缺少 SKILL.md：{clean}", code="missing_skill_md")
    return resolved


def publish_skill_to_hub(
    profile_name: str,
    skill_name: str,
    *,
    hub_id: Optional[str] = None,
    folder: Optional[str] = None,
    description: Optional[str] = None,
    version: Optional[str] = None,
    changelog: str = "",
) -> dict[str, Any]:
    session = get_auth_status()
    if not session["loggedIn"]:
        raise HubClientError(401, "尚未登录 DayDayOS Hub，请先在左侧 Hub 页面登录。", code="unauthenticated")
    prof_dir = _profile_dir_for(profile_name)
    skill_dir = _resolve_profile_skill_dir(prof_dir, skill_name)
    existing_meta = _read_skill_hub_meta(skill_dir) or {}
    target_hub_id = (hub_id or str(existing_meta.get("hub_id") or "")).strip()
    if not target_hub_id:
        raise HubClientError(400, "该技能尚未绑定 Hub，请先选择或新建一个 Hub。", code="hub_required")

    leaf_name = skill_name.replace("\\", "/").strip("/").split("/")[-1]
    clean_folder = "/".join(
        _sanitize_seg(seg) for seg in (folder if folder is not None else str(existing_meta.get("folder") or "")).strip("/").split("/") if seg.strip()
    )
    asset_id = str(existing_meta.get("asset_id") or "").strip()
    created = False
    if not asset_id:
        desc = (description or _extract_skill_description(skill_dir)).strip()
        res = _authed_request(
            "POST",
            f"/api/v1/hubs/{_quote_seg(target_hub_id)}/assets",
            body={
                "kind": "skill",
                "name": str(existing_meta.get("name") or leaf_name).strip(),
                "folder": clean_folder,
                "description": desc,
            },
        )
        asset_id = str(res["asset_id"])
        created = True

    prev_ver = str(existing_meta.get("version") or "").strip()
    next_ver = (version or "").strip() or (_bump_patch_version(prev_ver) if prev_ver and not created else "0.1.0")
    mount_name = skill_name.replace("\\", "/").strip("/")
    meta_path = skill_dir / "daydayos-hub.json"
    if created:
        # Bind locally immediately after asset creation so upload failures reuse the same asset_id.
        bound_meta = {
            **existing_meta,
            "schema_version": 1,
            "asset_id": asset_id,
            "kind": "skill",
            "hub_id": target_hub_id,
            "folder": clean_folder,
            "name": str(existing_meta.get("name") or leaf_name).strip(),
            "version": str(existing_meta.get("version") or "0.0.0"),
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        _write_json_private(meta_path, bound_meta)
        try:
            os.chmod(meta_path, 0o644)
        except OSError:
            pass
        _update_profile_config_hub_skill(
            prof_dir,
            asset_id=asset_id,
            hub_id=target_hub_id,
            name=bound_meta["name"],
            mount_name=mount_name,
        )
    meta = {
        **existing_meta,
        "schema_version": 1,
        "asset_id": asset_id,
        "kind": "skill",
        "hub_id": target_hub_id,
        "folder": clean_folder,
        "name": str(existing_meta.get("name") or leaf_name).strip(),
        "version": next_ver,
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    pkg = _build_skill_package_zip(skill_dir, meta)
    body, ctype = _build_multipart_body(
        {"version": next_ver, "changelog": (changelog or "").strip()},
        filename=f"{_sanitize_seg(meta['name'], 'skill')}-{next_ver}.zip",
        file_bytes=pkg,
    )
    raw = _authed_raw("POST", f"/api/v1/assets/{_quote_seg(asset_id)}/versions", data=body, content_type=ctype)
    uploaded = json.loads(raw.decode("utf-8"))
    meta["content_hash"] = str(uploaded.get("content_hash") or "")
    _write_json_private(meta_path, meta)
    try:
        os.chmod(meta_path, 0o644)
    except OSError:
        pass
    _update_profile_config_hub_skill(
        prof_dir,
        asset_id=asset_id,
        hub_id=target_hub_id,
        name=meta["name"],
        mount_name=mount_name,
    )
    _REMOTE_ASSET_CACHE.clear()
    return {
        "published": True,
        "kind": "skill",
        "created": created,
        "asset_id": asset_id,
        "hub_id": target_hub_id,
        "folder": clean_folder,
        "name": meta["name"],
        "version": next_ver,
        "revision": int(uploaded.get("revision") or 1),
        "content_hash": meta["content_hash"],
        "meta_path": str(meta_path),
    }
