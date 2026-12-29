"""Names this layer reads, writes and leaves alone."""

from __future__ import annotations

from pathlib import Path
from typing import Callable, Optional

CONFIG_NAME = ".config.yaml"
LEGACY_CONFIG_NAME = "_config.yaml"
INDEX_NAME = ".files.jsonl"
FILES_INDEX_NAME = ".files.index.jsonl"
TRASH_DIR = ".trash"
TRASH_NAME = ".trash.jsonl"
TRASH_INDEX_NAME = ".trash.index.jsonl"
STATE_DIR = ".daydayos"
DBASE_DB_FILE_NAME = "dbase.sqlite"
REFS_DB_FILE_NAME = "refs.sqlite"
INDEX_DB_FILE_NAME = "index.sqlite"
VECTORS_DB_FILE_NAME = "vectors.sqlite"
MEDIA_SUFFIXES = frozenset({
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp", ".heic",
    ".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v",
    ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg",
    ".pdf",
})
_SENSITIVE_PARTS = frozenset({".ssh", ".aws", ".gnupg", "mcp-tokens", ".kube", ".docker"})
_SENSITIVE_NAMES = frozenset({"auth.json", "credentials.json", "id_rsa", "id_ed25519"})
_SENSITIVE_SUFFIXES = (".pem", ".key", ".p12", ".pfx")
_DEFAULT_DENY: Optional[Callable[[Path], bool]] = None
MARKDOWN_SUFFIXES = (".md", ".markdown")
DATABASE_SUFFIX = ".dbase"  # our database view file: a document whose ``_id`` is a top-level YAML key
DBASE_CONFIG_SUFFIX = "_dbase_config"  # companion hidden folder: ``.<stem>_dbase_config``
DBASE_META_NAME = "meta.json"  # stores ``{"id": "<dbase_id>"}`` inside ``.<stem>_dbase_config`` (no .config.yaml there)
DBASE_TEMPLATES_DIR = "templates"
DBASE_TEMPLATES_META = "templates.json"  # repeat schedules & last-run dates for clean template .md files
ORDER_SUFFIX = "_order.jsonl"  # one per manually sorted view, inside ``.<stem>_dbase_config``
SKIP_DIRS = frozenset({
    # JS / Frontend / Electron / iOS / Android build outputs & dependencies
    "node_modules", "bower_components", "plugin-dist",
    "dist", "build", "coverage", "storybook-static",
    "Pods", "DerivedData", "Carthage",
    # Python environments & tool caches
    "venv", "__pycache__", "htmlcov", "site-packages",
    "pytest_cache", "mypy_cache", "ruff_cache",
    # OS / archive / sync junk
    "__MACOSX", "$RECYCLE.BIN", "System Volume Information",
})
_SKIP_DIRS_LOWER = frozenset(d.lower() for d in SKIP_DIRS)
SKIP_FILES = frozenset({
    # OS junk
    "thumbs.db", "desktop.ini", "icon\r",
    # Dependency lockfiles (large machine-generated text, noisy for search)
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb",
    "poetry.lock", "uv.lock", "cargo.lock", "podfile.lock",
    "composer.lock", "pipfile.lock", "gemfile.lock",
})
SKIP_FILE_SUFFIXES = (
    # Compiled bytecode, binaries & source maps
    ".pyc", ".pyo", ".pyd", ".so", ".dylib", ".dll", ".o", ".a", ".class", ".wasm", ".map",
    # Temporary, backup & incomplete download files
    ".tmp", ".temp", ".swp", ".swo", ".bak", ".part", ".crdownload", ".download", ".pid",
)
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024  # frontmatter / move rewrite safety guard
MAX_FTS_TEXT_BYTES = 16 * 1024 * 1024  # internal FTS5 text extraction guard (not a UI cap)
MAX_VECTOR_TEXT_BYTES = 10 * 1024 * 1024  # skip huge non-PDF text/office files during default vectorization
# Standard Markdown files other tools read: they never get an ``_id`` written into them.
STAMP_EXCLUDED_STEMS = frozenset({
    "readme", "changelog", "license", "contributing", "code_of_conduct", "security",
    "authors", "notice", "governance",
    "agents", "claude", "gemini", "skill", "soul",
})


def is_markdown(name: str) -> bool:
    return name.lower().endswith(MARKDOWN_SUFFIXES)


def is_database(name: str) -> bool:
    return name.lower().endswith(DATABASE_SUFFIX)


def is_dbase_config_dir(name: str) -> bool:
    """Whether ``name`` matches ``.<stem>_dbase_config``."""
    return name.startswith(".") and name.endswith(DBASE_CONFIG_SUFFIX) and len(name) > 1 + len(DBASE_CONFIG_SUFFIX)


def dbase_config_name(db_name_or_stem: str) -> str:
    stem = db_name_or_stem[:-len(DATABASE_SUFFIX)] if db_name_or_stem.lower().endswith(DATABASE_SUFFIX) else db_name_or_stem
    return f".{stem}{DBASE_CONFIG_SUFFIX}"


def dbase_config_dir(database: Path) -> Path:
    return database.parent / dbase_config_name(database.stem)


def is_document(name: str) -> bool:
    """What carries an ``_id`` and can own a same-name folder."""
    return is_markdown(name) or is_database(name)


def skipped_dir(name: str) -> bool:
    return name.startswith(".") or name in SKIP_DIRS or name.lower() in _SKIP_DIRS_LOWER


def skipped_file(name: str) -> bool:
    if name.startswith(".") or name == LEGACY_CONFIG_NAME:
        return True
    lower = name.lower()
    return lower in SKIP_FILES or lower.endswith(SKIP_FILE_SUFFIXES)


def builtin_excludes() -> dict[str, list[str]]:
    """Read-only summary of DayDayOS's built-in global exclusion rules (shown in settings UI)."""
    return {
        "dirs": sorted(SKIP_DIRS),
        "files": sorted(f for f in SKIP_FILES if f != "icon\r"),
        "suffixes": list(SKIP_FILE_SUFFIXES),
        "stampStems": sorted(STAMP_EXCLUDED_STEMS),
        "sensitiveParts": sorted(_SENSITIVE_PARTS),
        "sensitiveNames": sorted(_SENSITIVE_NAMES),
        "sensitiveSuffixes": list(_SENSITIVE_SUFFIXES),
    }


def stamp_excluded(name: str, extra: frozenset[str] = frozenset()) -> bool:
    """Whether ``name`` is a standard file (README, AGENTS, ...) that must not receive an ``_id``."""
    stem = Path(name).stem.lower()
    return stem in STAMP_EXCLUDED_STEMS or name.lower() in extra or stem in extra


def looks_sensitive(path: Path) -> bool:
    """A conservative stand-in for Hermes' credential denylist, used where Hermes is not running (the command line)."""
    parts = [part.lower() for part in path.parts]
    if any(part in _SENSITIVE_PARTS for part in parts):
        return True
    if any(parts[i] == ".config" and parts[i + 1] == "gh" for i in range(len(parts) - 1)):
        return True
    name = path.name.lower()
    return (name == ".env" or name.startswith(".env.") or name == ".envrc" or name.startswith(".env")
            or name in _SENSITIVE_NAMES or name.endswith(_SENSITIVE_SUFFIXES))


def default_deny() -> Callable[[Path], bool]:
    """Return Hermes' credential denylist when available at runtime, falling back to :func:`looks_sensitive`."""
    global _DEFAULT_DENY
    if _DEFAULT_DENY is None:
        try:
            from hermes_cli.web_routers.files import _is_sensitive_path
            if callable(_is_sensitive_path):
                _DEFAULT_DENY = lambda path, _fn=_is_sensitive_path: bool(_fn(path)) or looks_sensitive(path)
            else:
                _DEFAULT_DENY = looks_sensitive
        except Exception:  # noqa: BLE001 - Hermes runtime is optional
            _DEFAULT_DENY = looks_sensitive
    return _DEFAULT_DENY
