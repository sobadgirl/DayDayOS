"""Cross-platform adaptive CPU sampler and low-priority throttling for background vector indexing.

Pure stdlib only (no ``psutil`` required):
- macOS: ``mach.host_statistics(HOST_CPU_LOAD_INFO)`` delta (exact system CPU% across all P+E cores).
- Linux: ``/proc/stat`` delta.
- Windows: ``GetSystemTimes`` delta.
- Fallback: ``os.getloadavg()[0] / cpu_count``.

Thresholds scale by logical core count with a hysteresis band so background vector indexing pauses
under heavy load without rapidly flapping on and off, regardless of CPU model or OS.
"""

from __future__ import annotations

import os
import sys
import time
from dataclasses import dataclass
from typing import Callable, Optional


@dataclass(frozen=True)
class CpuThresholds:
    """Adaptive pause/resume thresholds for the current machine."""

    cores: int
    pause_percent: float
    resume_percent: float
    pause_load_per_core: float
    resume_load_per_core: float


def _env_float(name: str) -> Optional[float]:
    raw = (os.environ.get(name) or "").strip()
    if not raw:
        return None
    try:
        val = float(raw)
        return val if val > 0 else None
    except ValueError:
        return None


def adaptive_thresholds(cores: Optional[int] = None) -> CpuThresholds:
    """Return CPU pause/resume thresholds scaled to logical core count."""
    ncpu = max(1, int(cores if cores is not None else (os.cpu_count() or 4)))
    if ncpu <= 4:
        pause_pct, resume_pct = 70.0, 50.0
        pause_lpc, resume_lpc = 0.85, 0.60
    elif ncpu <= 10:
        pause_pct, resume_pct = 75.0, 55.0
        pause_lpc, resume_lpc = 1.00, 0.75
    else:
        pause_pct, resume_pct = 80.0, 60.0
        pause_lpc, resume_lpc = 1.15, 0.90

    env_pause = _env_float("DAYDAYOS_VECTOR_CPU_PAUSE")
    env_resume = _env_float("DAYDAYOS_VECTOR_CPU_RESUME")
    if env_pause is not None:
        pause_pct = min(98.0, max(20.0, env_pause))
    if env_resume is not None:
        resume_pct = min(pause_pct - 5.0, max(5.0, env_resume))
    else:
        resume_pct = min(resume_pct, max(5.0, pause_pct - 15.0))
    return CpuThresholds(
        cores=ncpu,
        pause_percent=pause_pct,
        resume_percent=resume_pct,
        pause_load_per_core=pause_lpc,
        resume_load_per_core=resume_lpc,
    )


def lower_process_priority() -> None:
    """Best-effort: run the current background worker at lower OS scheduling priority."""
    try:
        if sys.platform == "win32":
            import ctypes

            BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            ctypes.windll.kernel32.SetPriorityClass(handle, BELOW_NORMAL_PRIORITY_CLASS)
        elif hasattr(os, "nice"):
            # Only raise niceness toward 10; never fail if already lower-priority or restricted.
            current = os.nice(0)
            if current < 10:
                os.nice(10 - current)
    except OSError:
        pass


def _read_darwin_cpu_ticks() -> Optional[tuple[int, int]]:
    """Return ``(busy_ticks, total_ticks)`` via Mach ``host_statistics`` on macOS."""
    if sys.platform != "darwin":
        return None
    try:
        import ctypes

        HOST_CPU_LOAD_INFO = 3
        HOST_CPU_LOAD_INFO_COUNT = 4
        CPU_STATE_USER = 0
        CPU_STATE_SYSTEM = 1
        CPU_STATE_IDLE = 2
        CPU_STATE_NICE = 3

        libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
        mach_host_self = libc.mach_host_self
        mach_host_self.restype = ctypes.c_uint32
        host_statistics = libc.host_statistics
        host_statistics.argtypes = [
            ctypes.c_uint32,
            ctypes.c_int,
            ctypes.POINTER(ctypes.c_uint32),
            ctypes.POINTER(ctypes.c_uint32),
        ]
        host_statistics.restype = ctypes.c_int

        info = (ctypes.c_uint32 * HOST_CPU_LOAD_INFO_COUNT)()
        count = ctypes.c_uint32(HOST_CPU_LOAD_INFO_COUNT)
        kr = host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, info, ctypes.byref(count))
        if kr != 0 or count.value < 4:
            return None
        user = int(info[CPU_STATE_USER])
        system = int(info[CPU_STATE_SYSTEM])
        idle = int(info[CPU_STATE_IDLE])
        nice = int(info[CPU_STATE_NICE])
        busy = user + system + nice
        total = busy + idle
        return (busy, total) if total > 0 else None
    except Exception:  # noqa: BLE001
        return None


def _read_linux_cpu_ticks() -> Optional[tuple[int, int]]:
    """Return ``(busy_ticks, total_ticks)`` from ``/proc/stat`` on Linux."""
    if not sys.platform.startswith("linux"):
        return None
    try:
        with open("/proc/stat", "r", encoding="ascii") as fh:
            first = fh.readline()
        if not first.startswith("cpu "):
            return None
        parts = [int(p) for p in first.split()[1:]]
        if len(parts) < 4:
            return None
        idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
        total = sum(parts)
        busy = total - idle
        return (busy, total) if total > 0 else None
    except (OSError, ValueError):
        return None


def _read_windows_cpu_ticks() -> Optional[tuple[int, int]]:
    """Return ``(busy_ticks, total_ticks)`` via ``GetSystemTimes`` on Windows."""
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        class _FILETIME(ctypes.Structure):
            _fields_ = [("low", wintypes.DWORD), ("high", wintypes.DWORD)]

        def _val(ft: _FILETIME) -> int:
            return (int(ft.high) << 32) | int(ft.low)

        idle_ft, kernel_ft, user_ft = _FILETIME(), _FILETIME(), _FILETIME()
        ok = ctypes.windll.kernel32.GetSystemTimes(
            ctypes.byref(idle_ft), ctypes.byref(kernel_ft), ctypes.byref(user_ft)
        )
        if not ok:
            return None
        idle = _val(idle_ft)
        total = _val(kernel_ft) + _val(user_ft)  # kernel time includes idle time
        busy = max(0, total - idle)
        return (busy, total) if total > 0 else None
    except Exception:  # noqa: BLE001
        return None


def _read_platform_ticks() -> Optional[tuple[int, int]]:
    if sys.platform == "darwin":
        return _read_darwin_cpu_ticks()
    if sys.platform == "win32":
        return _read_windows_cpu_ticks()
    return _read_linux_cpu_ticks()


class SystemCpuMonitor:
    """Tracks system-wide CPU% (or normalized load fallback) with pause/resume hysteresis."""

    def __init__(
        self,
        *,
        thresholds: Optional[CpuThresholds] = None,
        tick_reader: Callable[[], Optional[tuple[int, int]]] = _read_platform_ticks,
        load_reader: Optional[Callable[[], Optional[float]]] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        clock_fn: Callable[[], float] = time.monotonic,
        poll_interval_s: float = 2.0,
        min_sample_s: float = 0.25,
    ):
        self.thresholds = thresholds or adaptive_thresholds()
        self._tick_reader = tick_reader
        self._load_reader = load_reader or self._default_load_per_core
        self._sleep = sleep_fn
        self._clock = clock_fn
        self.poll_interval_s = max(0.05, float(poll_interval_s))
        self.min_sample_s = max(0.0, float(min_sample_s))
        self._prev_ticks: Optional[tuple[int, int]] = None
        self._prev_at: float = 0.0
        self._last_percent: Optional[float] = None
        self._paused: bool = False

    def _default_load_per_core(self) -> Optional[float]:
        if not hasattr(os, "getloadavg"):
            return None
        try:
            load1 = os.getloadavg()[0]
            return float(load1) / self.thresholds.cores
        except OSError:
            return None

    def sample(self) -> tuple[Optional[float], Optional[float]]:
        """Return ``(cpu_percent_or_None, load_per_core_or_None)``."""
        now = self._clock()
        ticks = self._tick_reader()
        cpu_pct: Optional[float] = None
        if ticks is not None:
            if self._prev_ticks is None:
                self._prev_ticks = ticks
                self._prev_at = now
                cpu_pct = self._last_percent
            else:
                dt = now - self._prev_at
                d_busy = ticks[0] - self._prev_ticks[0]
                d_total = ticks[1] - self._prev_ticks[1]
                if d_total > 0 and dt >= self.min_sample_s:
                    cpu_pct = max(0.0, min(100.0, (d_busy / d_total) * 100.0))
                    self._last_percent = cpu_pct
                    self._prev_ticks = ticks
                    self._prev_at = now
                elif d_total < 0:
                    # Counter wrapped/reset; re-baseline.
                    self._prev_ticks = ticks
                    self._prev_at = now
                    cpu_pct = self._last_percent
                else:
                    cpu_pct = self._last_percent
        lpc = self._load_reader()
        return cpu_pct, lpc

    def should_pause(self) -> tuple[bool, str]:
        """Evaluate pause/resume state using hysteresis; returns ``(is_paused, human_label)``."""
        cpu_pct, lpc = self.sample()
        th = self.thresholds
        if cpu_pct is not None:
            if not self._paused and cpu_pct >= th.pause_percent:
                self._paused = True
            elif self._paused and cpu_pct <= th.resume_percent:
                self._paused = False
            label = f"CPU {round(cpu_pct)}%"
            return self._paused, label
        if lpc is not None:
            if not self._paused and lpc >= th.pause_load_per_core:
                self._paused = True
            elif self._paused and lpc <= th.resume_load_per_core:
                self._paused = False
            label = f"负载 {lpc:.2f}/核"
            return self._paused, label
        self._paused = False
        return False, ""

    def wait_if_busy(
        self,
        should_stop: Callable[[], bool],
        *,
        on_pause: Optional[Callable[[str], None]] = None,
        on_resume: Optional[Callable[[], None]] = None,
    ) -> bool:
        """Block politely while system CPU exceeds threshold. Returns ``False`` if stopped while waiting."""
        notified = False
        while True:
            if should_stop():
                return False
            paused, label = self.should_pause()
            if not paused:
                if notified and on_resume is not None:
                    on_resume()
                return True
            if not notified:
                notified = True
            if on_pause is not None:
                on_pause(label)
            self._sleep(self.poll_interval_s)
