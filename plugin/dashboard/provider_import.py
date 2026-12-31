"""Copy one selected AI service within a private, local Hermes workspace.

The launch profile owns this router. The browser receives display metadata,
never a credential, an environment variable name, or an endpoint address.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response

router = APIRouter()
_revision_key = secrets.token_bytes(32)
_slug = re.compile(r"[a-z0-9][a-z0-9_.-]{0,95}")
_model = re.compile(r"[\w.-]+(?:/[\w.:+-]+)*[:+\w.-]*")
_label = re.compile(r"[\w .+()（）/_-]{1,90}")
_credential = re.compile(r"[A-Z][A-Z0-9_]*_API_KEY")


def _dict(value):
    return value if isinstance(value, dict) else {}


def _deny():
    raise HTTPException(403, "Local workspace owner required")


def _changed():
    raise HTTPException(412, "Select the service again")


def _authorize(request: Request, source: str, target: str) -> tuple[Path, Path]:
    from hermes_cli.isolated_scope import isolated_launch_profile
    from hermes_cli.profiles import get_profile_dir, profile_exists, validate_profile_name
    from hermes_cli.web_server import _has_valid_session_token
    from hermes_cli.web_server_boundary import is_direct_loopback_request
    from hermes_constants import get_default_hermes_root, get_hermes_home, get_process_hermes_home

    # A signed-in public Webapp session, a relay and a secondary plugin host
    # cannot establish ownership of both profiles. Match /api/auth/me's
    # loopback identity, additionally requiring a direct connection.
    if (getattr(request.app.state, "auth_required", True) is not False
            or getattr(request.state, "session", None) is not None
            or request.query_params or not is_direct_loopback_request(request)
            or not _has_valid_session_token(request) or isolated_launch_profile()):
        _deny()
    root = get_default_hermes_root().resolve(strict=True)
    if get_process_hermes_home().resolve() != root or get_hermes_home().resolve() != root:
        _deny()
    if source == target:
        _deny()

    def home(name):
        if not isinstance(name, str) or name == "current":
            _deny()
        try:
            validate_profile_name(name)
        except ValueError:
            _deny()
        expected = root if name == "default" else root / "profiles" / name
        if not profile_exists(name) or get_profile_dir(name).resolve(strict=True) != expected:
            _deny()
        return expected

    return home(source), home(target)


def _versions(*homes):
    # Reject symlinks, junctions and shared credential files. A missing file
    # is normal for a new profile, and its creation also changes the revision.
    result = []
    for home in dict.fromkeys(homes):
        if (not home.is_dir() or home.resolve(strict=True) != home
                or hasattr(os, "geteuid") and home.stat().st_uid != os.geteuid()):
            _deny()
        for name in ("config.yaml", ".env", "auth.json"):
            path = home / name
            if path.is_symlink() or path.resolve() != path:
                _deny()
            try:
                stat = path.stat()
            except FileNotFoundError:
                result.append(None)
                continue
            if (not path.is_file() or stat.st_nlink != 1
                    or hasattr(os, "geteuid") and stat.st_uid != os.geteuid()):
                _deny()
            result.append((stat.st_ino, stat.st_mtime_ns, stat.st_size))
    return result


@dataclass
class _Profile:
    name: str
    cfg: dict = field(repr=False)
    env: dict = field(repr=False)
    secrets: dict = field(repr=False)
    accounts: dict
    pools: dict = field(repr=False)
    inherited: set
    trusted: set
    endpoints: list = field(repr=False)

    @property
    def pin(self):
        return _dict(self.cfg.get("model"))


def _read(name, providers, logins):
    from agent.secret_scope import get_secret
    from hermes_cli.auth import _load_auth_store, read_credential_pool
    from hermes_cli.config import load_env, read_raw_config_readonly
    from hermes_cli.config_backend import supports_file_tooling
    from hermes_cli.web_routers.config_env import _custom_endpoint_response, _catalog_provider_env_metadata
    from hermes_cli.web_server_oauth import login_inherited_from_root
    from hermes_cli.web_server_profiles import _config_profile_scope
    from providers import bundled_profile, get_provider_profile

    with _config_profile_scope(name, named=True):
        if not supports_file_tooling():
            _deny()
        cfg = read_raw_config_readonly()
        env = load_env()
        own = _load_auth_store()
        pools = {k: entries for k, entries in read_credential_pool().items() if entries}
        inherited = {k for k in pools if not _dict(own.get("credential_pool")).get(k)}
        # Provider plugins are scoped by home, too. Either profile can
        # override a built-in name or attach a second service to its key.
        metadata = _catalog_provider_env_metadata()
        trusted = set()
        keys = set()
        for slug, p in providers.items():
            key = p.api_key_env_vars[0]
            info = metadata.get(key, {})
            builtin = bundled_profile(slug)
            if (builtin and get_provider_profile(slug) is builtin
                    and info.get("provider") == slug and info.get("provider_primary")
                    and not info.get("provider_profiles")):
                trusted.add(slug)
                keys.update(p.api_key_env_vars)
                keys.update(_addresses(p))
        accounts = {}
        for slug in logins:
            rows = _dict(own.get("credential_pool")).get(slug) or []
            if (_dict(own.get("providers")).get(slug)
                    or any(_dict(row).get("auth_type") == "oauth" for row in rows)):
                accounts[slug] = name
            elif (login_inherited_from_root(slug) and
                  (slug not in pools or any(_dict(row).get("auth_type") == "oauth" for row in pools[slug]))):
                accounts[slug] = "default"
        return _Profile(name, cfg, env, {k: get_secret(k) for k in keys}, accounts, pools, inherited, trusted,
                        _custom_endpoint_response(cfg)["endpoints"])


def _addresses(provider):
    stem = provider.slug.upper().replace("-", "_")
    return {provider.base_url_env_var, stem + "_BASE_URL", stem + "_API_BASE",
            stem + "_API_URL", "HERMES_" + stem + "_BASE_URL"} - {""}


def _standard(profile, provider, key):
    # An env name can also be consumed by a hand-written endpoint or be
    # redirected by a model pin. Do not move a key across those boundaries.
    from hermes_cli.config_secret_refs import env_reference_owners
    from providers import bundled_profile
    slug = provider.slug
    if slug not in profile.trusted:
        return False
    if any(profile.secrets.get(name) or profile.env.get(name)
           for name in _addresses(provider) | set(provider.api_key_env_vars[1:])):
        return False
    builtin = bundled_profile(slug)
    names = {slug, *builtin.aliases}
    if any(str(k).strip().lower() in names for k in _dict(profile.cfg.get("providers"))):
        return False
    if any(str(row["name"]).strip().lower() in names for row in profile.endpoints):
        return False
    pin = dict(profile.pin)
    pinned = str(pin.get("provider") or "").strip().lower()
    if pinned in names:
        # Hermes can persist the canonical service address and the official
        # key pointer alongside the model when choosing a default.
        address = str(pin.get("base_url") or "").rstrip("/")
        if address and address != str(builtin.base_url).rstrip("/"):
            return False
        for field_name, expected in (("key_env", key), ("api_key_env", key), ("api_key", "${" + key + "}")):
            if pin.get(field_name) and pin.pop(field_name) != expected:
                return False
    elif pinned in ("", "auto") and pin.get("base_url"):
        return False
    other = {**profile.cfg, "model": pin}
    if env_reference_owners(other, key) or key in str(other):
        return False
    for row in profile.pools.get(slug, ()):
        if _dict(row).get("source") != "env:" + key:
            return False
        if row.get("base_url") and str(row["base_url"]).rstrip("/") != str(builtin.base_url).rstrip("/"):
            return False
    return True


@dataclass
class _Offer:
    provider: str
    label: str
    method: str
    model: str
    current: bool
    binding: tuple = field(default=(), repr=False)

    def public(self, revision):
        # A selection is invalidated by edits, even if the UI still has its
        # old row. The digest is not an authorization or a saved business ID.
        label = self.label if _label.fullmatch(self.label) and not self.label.startswith((".", "/")) else self.provider
        row = dict(provider=self.provider, label=label, model=self.model,
                   method=self.method, current=self.current)
        raw = json.dumps([revision, row], sort_keys=True).encode()
        row["id"] = hashlib.blake2b(raw, key=_revision_key, digest_size=16).hexdigest()
        return row


def _safe_model(model):
    if not isinstance(model, str) or len(model) > 255 or not _model.fullmatch(model):
        return ""
    return "" if any(part in (".", "..") for part in model.split("/")) else model


def _offers(source, target, providers, logins):
    pin = source.pin
    current = pin.get("provider")
    model = _safe_model(pin.get("default") or pin.get("name"))
    for slug, provider in providers.items():
        key = provider.api_key_env_vars[0]
        value = source.env.get(key)
        if not value:
            continue
        method = "unavailable"
        if (value == source.secrets.get(key) and value.strip() == value and not re.search(r"[\r\n\x00$]", value)
                and all(_standard(p, provider, key) for p in (source, target))):
            if target.env.get(key) == target.secrets.get(key) == value:
                method = "reuse"
            # A root env-seeded pool alone does not count as explicit
            # configuration in a named profile's model picker. Only an
            # explicit import from its owner may add that binding here.
            elif (not target.secrets.get(key) and not target.env.get(key)
                  and (slug not in target.pools or source.name == "default" and slug in target.inherited)):
                method = "import"
        yield _Offer(slug, provider.label, method, model if current == slug else "", current == slug, ("key", key, value))

    for slug, owner in source.accounts.items():
        if slug == "nous" and current == slug and model == "nous/welcome":
            continue
        card = logins[slug]
        method = "unavailable"
        if target.accounts.get(slug) == owner:
            method = "reuse"
        elif slug not in target.accounts and card["flow"] in ("device_code", "pkce"):
            method = "login"
        yield _Offer(slug, card["name"], method, model if current == slug else "", current == slug)
    yield from _local_offers(source, target)


def _keyless(profile, row):
    if row["source"] == "direct-config":
        entry = profile.pin
    elif row["source"] == "providers":
        entry = _dict(_dict(profile.cfg.get("providers")).get(row["id"]))
    elif row["source"] == "custom_providers":
        # Hermes 1.1 also writes this list during first-run model selection.
        # The public endpoint row normalizes away some credential fields.
        # Verify the unique original entry and the active model's mirror.
        from hermes_cli.web_routers.config_env import _custom_endpoint_id
        legacy = profile.cfg.get("custom_providers")
        if not isinstance(legacy, list):
            return False
        matches = [item for item in legacy if isinstance(item, dict)
                   and _custom_endpoint_id(str(item.get("name") or "")) == row["id"]]
        if len(matches) != 1:
            return False
        entry = matches[0]
        if (str(entry.get("base_url") or "").rstrip("/") != row["base_url"].rstrip("/")
                or row["is_current"] and not _no_credentials(profile.pin)):
            return False
    else:
        return False
    return bool(entry) and not row["has_api_key"] and _no_credentials(entry)


def _no_credentials(entry):
    return not any(entry.get(k) for k in (
        "api_key", "key_env", "api_key_env", "apiKey", "apiKeyEnv", "keyEnv", "key_cmd", "keyCmd",
        "headers", "extra_headers", "extraHeaders", "request_overrides", "requestOverrides",
    ))


def _local_offers(source, target):
    from hermes_cli.config import find_provider_entry
    for endpoint in source.endpoints:
        address = endpoint["base_url"].rstrip("/")
        current = endpoint["is_current"]
        model = _safe_model((source.pin.get("default") if current else "") or endpoint["model"])
        try:
            url = urlsplit(address)
            safe = (url.scheme in {"http", "https"} and url.hostname in {"localhost", "127.0.0.1", "::1"}
                    and url.port and url.username is None and url.password is None
                    and not (url.query or url.fragment) and url.path in ("", "/v1")
                    and _keyless(source, endpoint))
        except ValueError:
            safe = False
        # Generate a stable new name, never let a source profile name an
        # existing target block or replace its credential. No discovery,
        # headers, custom commands or keys are copied.
        identifier = "local-" + hashlib.sha256(address.encode()).hexdigest()[:12]
        method = "unavailable"
        if safe and model:
            matches = [row for row in target.endpoints if row["id"] == identifier]
            if matches:
                row = matches[0]
                if (row["base_url"].rstrip("/") == address and _keyless(target, row)
                        and model in row["models"] and row["api_mode"] == endpoint["api_mode"]):
                    method = "reuse"
            elif (find_provider_entry(_dict(target.cfg.get("providers")), identifier)[1] is None
                  and not any(row["base_url"].rstrip("/") == address for row in target.endpoints)):
                method = "import"
        yield _Offer(identifier, "本机 AI 服务" if safe else "自定义 AI 服务", method,
                     model, current, ("local", address, endpoint["api_mode"]))


def _save(target, offer):
    kind, first, second = offer.binding
    if kind == "local":
        from hermes_cli.config import read_raw_config_readonly
        from hermes_cli.web_models import CustomEndpointUpdate
        from hermes_cli.web_routers.config_env import _custom_endpoint_response, upsert_custom_endpoint
        address, api_mode = first, second
        response = upsert_custom_endpoint(CustomEndpointUpdate(
            id=offer.provider, name="本机 AI 服务 " + offer.provider[-5:], base_url=address, model=offer.model, models=[offer.model],
            api_mode=api_mode, discover_models=False, make_default=False,
        ), profile=target)
        saved = _custom_endpoint_response(read_raw_config_readonly())["endpoints"]
        if (not response.get("ok") or response.get("id") != offer.provider or
                not any(row["id"] == offer.provider and row["base_url"] == address and row["model"] == offer.model
                        and row["api_mode"] == api_mode and not row["has_api_key"] for row in saved)):
            raise RuntimeError("Endpoint save not confirmed")
    else:
        from hermes_cli.config import load_env
        from hermes_cli.credential_lifecycle import save_provider_env_credential
        key, value = first, second
        if load_env().get(key):
            _changed()
        result = save_provider_env_credential(key, value)
        if result.get("ok") is not True or result.get("key") != key or load_env().get(key) != value:
            raise RuntimeError("Credential save not confirmed")


def _transfer(request: Request, body: dict, *, apply: bool):
    from hermes_cli.config_backend import CONFIG_MUTATION_LOCK
    from hermes_cli.provider_catalog import provider_catalog
    from hermes_cli.web_routers.config_env import _catalog_provider_env_metadata
    from hermes_cli.web_routers.oauth import _build_oauth_catalog
    from hermes_cli.web_routers.save_gate import SAVE_GATE
    from hermes_cli.web_server_profiles import _config_profile_scope
    from hermes_constants import get_default_hermes_root

    if set(body) != ({"source", "target", "id"} if apply else {"source", "target"}):
        _deny()
    source, target = body["source"], body["target"]
    homes = (*_authorize(request, source, target), get_default_hermes_root().resolve())
    versions = _versions(*homes)
    # Only dedicated, primary AI provider keys from the official catalog.
    # Never allow a client to name a variable or import a shared tool token.
    metadata = _catalog_provider_env_metadata()
    providers = {}
    for p in provider_catalog():
        if p.tab != "keys" or not p.api_key_env_vars or not _slug.fullmatch(p.slug):
            continue
        key = p.api_key_env_vars[0]
        info = metadata.get(key, {})
        if (_credential.fullmatch(key) and info.get("provider") == p.slug and info.get("provider_primary")
                and not info.get("provider_profiles")):
            providers[p.slug] = p
    logins = {p["id"]: p for p in _build_oauth_catalog() if _slug.fullmatch(p["id"])}
    before, after = (_read(name, providers, logins) for name in (source, target))
    revision = (source, target, versions)
    choices = [(offer.public((revision, index)), offer)
               for index, offer in enumerate(_offers(before, after, providers, logins))]
    if versions != _versions(*homes):
        _changed()
    result = {"source": source, "target": target}
    if not apply:
        return {**result, "choices": sorted((row for row, _ in choices), key=lambda row: not row["current"])}
    match = [(row, offer) for row, offer in choices if row["id"] == body["id"]]
    if len(match) != 1 or match[0][1].method not in ("reuse", "import"):
        _changed()
    row, offer = match[0]
    if offer.method == "import":
        with _config_profile_scope(target, named=True), SAVE_GATE.save(), CONFIG_MUTATION_LOCK:
            if versions != _versions(*homes):
                _changed()
            _save(target, offer)
    return {**result, "ok": True, "id": row["id"], "provider": offer.provider}


def _handle(request, response, body, *, apply):
    response.headers["Cache-Control"] = "no-store"
    try:
        return _transfer(request, body, apply=apply)
    except HTTPException as error:
        if error.status_code in (403, 412):
            raise HTTPException(error.status_code, "Service selection refused") from None
    except (Exception, SystemExit):  # Hermes ConfigBackendUnavailable is a SystemExit.
        pass
    # Never forward upstream exceptions, which may contain paths or secrets.
    raise HTTPException(503, "Could not confirm provider settings")


@router.post("/providers/import-options")
def import_options(request: Request, response: Response, body: dict):
    return _handle(request, response, body, apply=False)


@router.post("/providers/import")
def import_provider(request: Request, response: Response, body: dict):
    return _handle(request, response, body, apply=True)
