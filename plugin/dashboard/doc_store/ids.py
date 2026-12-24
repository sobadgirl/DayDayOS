"""Document ids: a short, time-ordered token such as ``01KB3X7M2QAZ4N8F``.

Ten Crockford base-32 characters of millisecond time followed by six random ones. The token carries no
business meaning and is never changed once written.
"""

from __future__ import annotations

import re
import secrets
import time
from typing import Optional

_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
# Existing ``_id`` values written by hand or other tools are accepted as long as they are plain tokens.
ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{6,64}$")


def new_id(now_ms: Optional[int] = None) -> str:
    stamp = int(time.time() * 1000) if now_ms is None else now_ms
    head = "".join(_ALPHABET[(stamp >> shift) & 31] for shift in range(45, -1, -5))
    return head + "".join(secrets.choice(_ALPHABET) for _ in range(6))


def valid_id(value: object) -> bool:
    return isinstance(value, str) and bool(ID_PATTERN.match(value))
