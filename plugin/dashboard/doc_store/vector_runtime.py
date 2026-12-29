"""Discover the local multimodal embedding runtime (EmbeddingGemma 2 edge + sqlite-vec).

Canonical fixed layout under ``<DAYDAYOS_HOME>`` (``~/.daydayos`` on macOS/Linux, ``%LOCALAPPDATA%\\DayDayOS`` on Windows):
- Model: ``<DAYDAYOS_HOME>/models/embeddinggemma-2-lite/model.litertlm``
- Python venv: ``<DAYDAYOS_HOME>/venv/bin/python`` (Windows: ``Scripts/python.exe``)
- Writable LiteRT cache: ``<DAYDAYOS_HOME>/cache/litert_<backend>``

Explicit ``DAYDAYOS_VECTOR_PYTHON`` / ``DAYDAYOS_VECTOR_MODEL`` env vars or ``<DAYDAYOS_HOME>/config.yaml`` keys
override those paths when set; there is no fallback to any external prototype directory.
"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Optional

from . import config as folder_config
from . import local_store

_CACHE_TTL_S = 30.0
_CACHE_LOCK = threading.Lock()
_CACHED: Optional[tuple[float, "VectorRuntime"]] = None
_MODEL_VERSION = "embeddinggemma-2-lite-int8-v1"
_DEFAULT_DIM = 768


@dataclass(frozen=True)
class VectorRuntime:
    available: bool
    python: Optional[str] = None
    model: Optional[str] = None
    backend: str = "gpu"
    cache_dir: Optional[str] = None
    ffmpeg: Optional[str] = None
    ffprobe: Optional[str] = None
    pdftoppm: Optional[str] = None
    pdfinfo: Optional[str] = None
    model_version: str = _MODEL_VERSION
    dim: int = _DEFAULT_DIM
    reason: Optional[str] = None

    def to_public(self) -> dict:
        data = asdict(self)
        # Keep only basename-safe summary in UI status? Paths stay local; keep boolean capabilities crisp.
        return {
            "available": self.available,
            "backend": self.backend,
            "modelVersion": self.model_version,
            "hasVideoTools": bool(self.ffmpeg and self.ffprobe),
            "hasPdfTools": bool(self.pdftoppm and self.pdfinfo),
            "reason": self.reason,
        }


def _read_home_config() -> dict:
    cfg = local_store.home() / "config.yaml"
    try:
        data = folder_config._mapping(cfg.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, UnicodeDecodeError):
        return {}


_PYTHON_ENV_STRIP = (
    "PYTHONPATH",
    "PYTHONHOME",
    "PYTHONSTARTUP",
    "PYTHONUSERBASE",
    "VIRTUAL_ENV",
    "CONDA_PREFIX",
    "CONDA_DEFAULT_ENV",
    "__PYVENV_LAUNCHER__",
)


def clean_env(*, pythonpath: Optional[str] = None) -> dict[str, str]:
    """Return a subprocess environment isolated from Hermes' Python 3.11 ``PYTHONPATH`` / venv vars."""
    env = {k: v for k, v in os.environ.items() if k not in _PYTHON_ENV_STRIP}
    env["PYTHONNOUSERSITE"] = "1"
    if pythonpath:
        env["PYTHONPATH"] = pythonpath
    return env


def _probe_python(python_path: str) -> tuple[bool, str]:
    if not python_path or not Path(python_path).is_file():
        return False, "找不到向量 Python 运行时。"
    try:
        res = subprocess.run(
            [python_path, "-E", "-s", "-c", "import sqlite_vec, litert_lm, numpy, PIL"],
            env=clean_env(),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=10,
            check=False,
        )
        if res.returncode == 0:
            return True, ""
        err = res.stderr.decode("utf-8", errors="ignore").strip().splitlines()
        last = err[-1] if err else f"exit {res.returncode}"
        return False, f"向量运行时缺少依赖（{last[:120]}）。"
    except Exception as exc:  # noqa: BLE001
        return False, f"探测向量运行时失败：{type(exc).__name__}"


def _default_backend(cfg: dict) -> str:
    raw = (os.environ.get("DAYDAYOS_VECTOR_BACKEND") or cfg.get("vector_backend") or "").strip().lower()
    if raw in ("gpu", "cpu"):
        return raw
    if sys.platform == "darwin" and platform.machine().lower() in ("arm64", "aarch64"):
        return "gpu"
    return "cpu"


def _canonical_venv_python() -> Path:
    base = local_store.home() / "venv"
    return base / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def _canonical_model_path() -> Path:
    return local_store.home() / "models" / "embeddinggemma-2-lite" / "model.litertlm"


def _candidate_pythons(cfg: dict) -> list[str]:
    out: list[str] = []
    env_py = (os.environ.get("DAYDAYOS_VECTOR_PYTHON") or "").strip()
    if env_py:
        out.append(str(Path(env_py).expanduser()))
    cfg_py = cfg.get("vector_python")
    if isinstance(cfg_py, str) and cfg_py.strip():
        out.append(str(Path(cfg_py.strip()).expanduser()))
    venv_py = _canonical_venv_python()
    out.append(str(venv_py))
    out.append(sys.executable)
    seen: set[str] = set()
    uniq: list[str] = []
    for item in out:
        if item and item not in seen:
            seen.add(item)
            uniq.append(item)
    return uniq


def _candidate_models(cfg: dict) -> list[str]:
    out: list[str] = []
    env_model = (os.environ.get("DAYDAYOS_VECTOR_MODEL") or "").strip()
    if env_model:
        out.append(str(Path(env_model).expanduser()))
    cfg_model = cfg.get("vector_model")
    if isinstance(cfg_model, str) and cfg_model.strip():
        out.append(str(Path(cfg_model.strip()).expanduser()))
    out.append(str(_canonical_model_path()))
    seen: set[str] = set()
    uniq: list[str] = []
    for item in out:
        if item and item not in seen:
            seen.add(item)
            uniq.append(item)
    return uniq


def _detect() -> VectorRuntime:
    cfg = _read_home_config()
    backend = _default_backend(cfg)
    cache_dir = str(local_store.home() / "cache" / f"litert_{backend}")
    ffmpeg = shutil.which("ffmpeg")
    ffprobe = shutil.which("ffprobe")
    pdftoppm = shutil.which("pdftoppm")
    pdfinfo = shutil.which("pdfinfo")

    chosen_model = next((p for p in _candidate_models(cfg) if Path(p).is_file()), None)
    if chosen_model is None:
        return VectorRuntime(
            available=False,
            backend=backend,
            cache_dir=cache_dir,
            ffmpeg=ffmpeg,
            ffprobe=ffprobe,
            pdftoppm=pdftoppm,
            pdfinfo=pdfinfo,
            reason="未找到 EmbeddingGemma 2 端侧模型（model.litertlm）。",
        )

    last_reason = "未找到包含 sqlite-vec 与 litert-lm 的 Python 环境。"
    chosen_py: Optional[str] = None
    for py in _candidate_pythons(cfg):
        ok, err = _probe_python(py)
        if ok:
            chosen_py = py
            break
        if err:
            last_reason = err

    if chosen_py is None:
        return VectorRuntime(
            available=False,
            model=chosen_model,
            backend=backend,
            cache_dir=cache_dir,
            ffmpeg=ffmpeg,
            ffprobe=ffprobe,
            pdftoppm=pdftoppm,
            pdfinfo=pdfinfo,
            reason=last_reason,
        )

    return VectorRuntime(
        available=True,
        python=chosen_py,
        model=chosen_model,
        backend=backend,
        cache_dir=cache_dir,
        ffmpeg=ffmpeg,
        ffprobe=ffprobe,
        pdftoppm=pdftoppm,
        pdfinfo=pdfinfo,
    )


def detect(*, refresh: bool = False) -> VectorRuntime:
    """Return cached runtime capabilities (TTL 30s)."""
    now = time.monotonic()
    with _CACHE_LOCK:
        global _CACHED
        if not refresh and _CACHED is not None and now - _CACHED[0] < _CACHE_TTL_S:
            return _CACHED[1]
        info = _detect()
        _CACHED = (now, info)
        return info


def socket_path() -> Path:
    return local_store.home() / "vector.sock"


def daemon_lock_path() -> Path:
    return local_store.home() / "vector-daemon.lock"


def global_lock_path() -> Path:
    return local_store.db_home() / "vectors.lock"
