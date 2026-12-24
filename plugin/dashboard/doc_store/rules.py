"""Names this layer reads, writes and leaves alone."""

from __future__ import annotations

from pathlib import Path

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
MARKDOWN_SUFFIXES = (".md", ".markdown")
DATABASE_SUFFIX = ".dbase"  # our database view file: a document whose ``_id`` is a top-level YAML key
DBASE_CONFIG_SUFFIX = "_dbase_config"  # companion hidden folder: ``.<stem>_dbase_config``
DBASE_META_NAME = "meta.json"  # stores ``{"id": "<dbase_id>"}`` inside ``.<stem>_dbase_config`` (no .config.yaml there)
DBASE_TEMPLATES_DIR = "templates"
DBASE_TEMPLATES_META = "templates.json"  # repeat schedules & last-run dates for clean template .md files
ORDER_SUFFIX = "_order.jsonl"  # one per manually sorted view, inside ``.<stem>_dbase_config``
SKIP_DIRS = {"node_modules", "venv", "__pycache__", "dist", "build", "plugin-dist"}
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
# Standard Markdown files other tools read: they never get an ``_id`` written into them.
STAMP_EXCLUDED_STEMS = {
    "readme", "changelog", "license", "contributing", "code_of_conduct", "security",
    "agents", "claude", "gemini", "skill",
}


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
    return name.startswith(".") or name in SKIP_DIRS


def skipped_file(name: str) -> bool:
    return name.startswith(".") or name == LEGACY_CONFIG_NAME


def stamp_excluded(name: str, extra: frozenset[str] = frozenset()) -> bool:
    """Whether ``name`` is a standard file (README, AGENTS, ...) that must not receive an ``_id``."""
    stem = Path(name).stem.lower()
    return stem in STAMP_EXCLUDED_STEMS or name.lower() in extra or stem in extra


def looks_sensitive(path: Path) -> bool:
    """A conservative stand-in for Hermes' credential denylist, used where Hermes is not running (the command line)."""
    name = path.name.lower()
    return (name.startswith(".env") or name in {"auth.json", "credentials.json", "id_rsa", "id_ed25519"}
            or name.endswith((".pem", ".key", ".p12")))
