from __future__ import annotations

import ctypes
import os
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterator, Optional

_COPYFILE_XATTR = 1 << 2  # <copyfile.h>


def _copy_tags(source, target) -> None:
    """Carry extended attributes (Finder tags and comments) from ``source`` to ``target``."""
    try:
        if sys.platform == "darwin":
            ctypes.CDLL(None).copyfile(os.fsencode(source), os.fsencode(target), None, _COPYFILE_XATTR)
        elif hasattr(os, "listxattr"):
            for name in os.listxattr(source):
                os.setxattr(target, name, os.getxattr(source, name))
    except OSError:
        pass  # the content matters more than the tags


@contextmanager
def keeping_metadata(source: Optional[Path]) -> Iterator[Callable[[str], None]]:
    """Remember ``source``'s creation date and tags; yield a function that puts them on its replacement.

    Writing through a temporary file makes a new file, which would otherwise look created just now.
    """
    try:
        before = os.stat(source) if source is not None else None
    except OSError:
        before = None
    if before is None:
        yield lambda target: None
        return
    handle, holder = tempfile.mkstemp(prefix="daydayos-meta-")
    os.close(handle)
    try:
        _copy_tags(source, holder)

        def restore(target) -> None:
            _copy_tags(holder, target)
            birth = getattr(before, "st_birthtime", None)
            if birth is None:
                return
            try:
                # On APFS / HFS+ an mtime earlier than the creation date pulls the creation date back with it.
                os.utime(target, (birth, birth))
                os.utime(target)
            except OSError:
                pass

        yield restore
    finally:
        os.unlink(holder)


def atomic_write(path: Path, data: bytes) -> None:
    """Replace ``path`` through a temporary file next to it, keeping its permissions, creation date and tags."""
    try:
        mode = path.stat().st_mode & 0o7777
    except OSError:
        mode = None
    handle, temporary = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with keeping_metadata(path) as restore:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
            if mode is not None:
                os.chmod(temporary, mode)
            restore(temporary)
            os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
