"""The plain log file for running the program itself: starts, stops, crashes. For people, never read back by code.

What happened to the user's files belongs in ``logs.sqlite`` (``task_store``), not here. Document text never does.
"""

from __future__ import annotations

import os
import time
import traceback
from pathlib import Path

from .errors import DocStoreError
from .local_store import log_home
from .run_lock import RunLock

FILE_NAME = "doc_store.log"
MAX_BYTES = 5 * 1024 * 1024
KEEP = 4  # older files kept beside the current one, so at most about 25 MB in all


def path() -> Path:
    return log_home() / FILE_NAME


def _rotate(target: Path) -> None:
    if not target.exists() or target.stat().st_size < MAX_BYTES:
        return
    lock = RunLock(target.with_name(FILE_NAME + ".lock"))
    if not lock.acquire():
        return
    try:
        if target.stat().st_size >= MAX_BYTES:  # another process may have done it already
            for number in range(KEEP - 1, 0, -1):
                older = target.with_name(f"{FILE_NAME}.{number}")
                if older.exists():
                    os.replace(older, target.with_name(f"{FILE_NAME}.{number + 1}"))
            os.replace(target, target.with_name(f"{FILE_NAME}.1"))
    finally:
        lock.release()


def write(message: str, level: str = "INFO") -> None:
    """Append one entry. Logging never fails the work it describes."""
    try:
        target = path()
        target.parent.mkdir(parents=True, exist_ok=True)
        _rotate(target)
        with target.open("a", encoding="utf-8") as stream:
            stream.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {level} pid={os.getpid()} {message}\n")
    except OSError:
        pass


def describe(error: BaseException) -> str:
    """What went wrong without quoting the message of an unknown error, which may contain document text."""
    if isinstance(error, DocStoreError):
        return error.message
    if isinstance(error, OSError):
        return f"{type(error).__name__}: {error.strerror or error.errno}"
    return type(error).__name__


def failure(message: str, error: BaseException) -> None:
    frames = "".join(traceback.format_tb(error.__traceback__)).rstrip()
    write(f"{message}：{describe(error)}\n{frames}", "ERROR")
