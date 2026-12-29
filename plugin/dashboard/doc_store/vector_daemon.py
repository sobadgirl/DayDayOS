"""Persistent local Unix-socket daemon holding EmbeddingGemma 2 warm for fast semantic search.

Runs in the vector runtime Python (where ``sqlite_vec`` and ``litert_lm`` are installed).
Hermes / CLI talk to it over ``<DAYDAYOS_HOME>/vector.sock`` (mode ``0600``) using pure stdlib sockets.
Exits cleanly after 10 minutes idle so the model does not stay resident in RAM forever.
"""

from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Optional

from . import runlog, vector_runtime, vector_store
from .run_lock import RunLock, held

IDLE_TIMEOUT_S = 600.0
CONNECT_TIMEOUT_S = 1.5
QUERY_TIMEOUT_S = 20.0
SPAWN_WAIT_S = 20.0


def _recv_line(sock: socket.socket) -> bytes:
    buf = bytearray()
    while len(buf) < 1024 * 1024:
        chunk = sock.recv(65536)
        if not chunk:
            break
        nl = chunk.find(b"\n")
        if nl >= 0:
            buf.extend(chunk[:nl])
            break
        buf.extend(chunk)
    return bytes(buf)


def _send_request(sock_path: Path, payload: dict[str, Any], timeout: float = QUERY_TIMEOUT_S) -> dict[str, Any]:
    client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    client.settimeout(timeout)
    try:
        client.connect(str(sock_path))
        client.sendall(json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n")
        raw = _recv_line(client)
        if not raw:
            raise OSError("empty daemon response")
        return json.loads(raw.decode("utf-8"))
    finally:
        client.close()


def _spawn_daemon(rt: vector_runtime.VectorRuntime) -> None:
    if not rt.python:
        return
    package = Path(__file__).resolve().parent.parent
    log_path = runlog.path()
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("ab") as output:
        subprocess.Popen(
            [rt.python, "-m", "doc_store.vector_daemon"],
            cwd=package,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=output,
            env=vector_runtime.clean_env(pythonpath=str(package)),
            start_new_session=True,
        )


def search_via_daemon(
    root: Path,
    query: str,
    *,
    category: Optional[str] = None,
    limit: int = 40,
    offset: int = 0,
    wait_start: bool = False,
) -> dict[str, Any]:
    """Query semantic vectors via the local daemon (safe to call from Hermes Python 3.11)."""
    if not hasattr(socket, "AF_UNIX"):
        return {"status": "unavailable", "reason": "当前系统暂不支持本地向量守护进程。", "items": []}
    rt = vector_runtime.detect()
    if not rt.available:
        return {"status": "unavailable", "reason": rt.reason or "未配置语义检索运行时。", "items": []}
    st = vector_store.stats(root)
    if not st["exists"] or int(st.get("chunks") or 0) == 0:
        return {"status": "empty", "model": rt.model_version, "totalChunks": 0, "items": []}

    sock_path = vector_runtime.socket_path()
    payload = {
        "op": "search",
        "root": str(Path(os.path.realpath(root))),
        "query": query,
        "category": category,
        "limit": limit,
        "offset": max(0, int(offset or 0)),
    }
    if sock_path.exists():
        try:
            return _send_request(sock_path, payload, timeout=QUERY_TIMEOUT_S)
        except (OSError, ValueError):
            pass

    if not held(vector_runtime.daemon_lock_path()):
        try:
            _spawn_daemon(rt)
        except OSError as exc:
            return {"status": "error", "reason": f"无法启动语义检索进程：{exc.strerror or exc}", "items": []}

    if not wait_start:
        return {"status": "warming", "model": rt.model_version, "totalChunks": int(st.get("chunks") or 0), "items": []}

    deadline = time.monotonic() + SPAWN_WAIT_S
    while time.monotonic() < deadline:
        if sock_path.exists():
            try:
                return _send_request(sock_path, payload, timeout=QUERY_TIMEOUT_S)
            except (OSError, ValueError):
                pass
        time.sleep(0.25)
    return {"status": "warming", "model": rt.model_version, "totalChunks": int(st.get("chunks") or 0), "items": []}


def serve() -> int:
    if not hasattr(socket, "AF_UNIX"):
        return 1
    rt = vector_runtime.detect(refresh=True)
    if not rt.available:
        runlog.write(f"vector-daemon unavailable: {rt.reason}", "WARN")
        return 1
    lock = RunLock(vector_runtime.daemon_lock_path())
    if not lock.acquire(wait=0.2):
        return 0
    sock_path = vector_runtime.socket_path()
    sock_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        if sock_path.exists():
            sock_path.unlink()
    except OSError:
        pass

    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(str(sock_path))
    os.chmod(sock_path, 0o600)
    server.listen(16)
    server.settimeout(1.0)

    embedder = vector_store.LiteRTEmbedder(rt)
    embed_cache: OrderedDict[str, bytes] = OrderedDict()
    stop_event = threading.Event()
    last_used = [time.monotonic()]
    state_lock = threading.Lock()

    def _on_signal(_signum, _frame) -> None:
        stop_event.set()

    signal.signal(signal.SIGTERM, _on_signal)
    signal.signal(signal.SIGINT, _on_signal)

    def handle_conn(conn: socket.socket) -> None:
        try:
            conn.settimeout(QUERY_TIMEOUT_S)
            raw = _recv_line(conn)
            if not raw:
                return
            req = json.loads(raw.decode("utf-8"))
            with state_lock:
                last_used[0] = time.monotonic()
            op = req.get("op")
            if op == "ping":
                resp: dict[str, Any] = {"ok": True, "model": rt.model_version, "backend": rt.backend}
            elif op == "shutdown":
                stop_event.set()
                resp = {"ok": True}
            elif op == "search":
                root_raw = str(req.get("root") or "")
                query = str(req.get("query") or "").strip()[:500]
                if not root_raw or not query:
                    resp = {"status": "ready", "model": rt.model_version, "totalChunks": 0, "items": []}
                else:
                    t0 = time.monotonic()
                    with state_lock:
                        q_blob = embed_cache.get(query)
                        if q_blob is not None:
                            embed_cache.move_to_end(query)
                    if q_blob is None:
                        q_blob = embedder.embed_query(query)
                        with state_lock:
                            embed_cache[query] = q_blob
                            embed_cache.move_to_end(query)
                            while len(embed_cache) > 8:
                                embed_cache.popitem(last=False)
                    embed_ms = round((time.monotonic() - t0) * 1000)
                    t1 = time.monotonic()
                    req_limit = max(1, min(int(req.get("limit") or 40), 100))
                    req_offset = max(0, int(req.get("offset") or 0))
                    found = vector_store.search_vectors(
                        Path(root_raw),
                        q_blob,
                        category=req.get("category") or None,
                        limit=req_limit,
                        offset=req_offset,
                    )
                    search_ms = round((time.monotonic() - t1) * 1000, 1)
                    resp = {
                        "status": "ready" if found["totalChunks"] > 0 else "empty",
                        "model": rt.model_version,
                        "embedMs": embed_ms,
                        "searchMs": search_ms,
                        "totalChunks": found["totalChunks"],
                        "hasMore": bool(found.get("hasMore")),
                        "offset": int(found.get("offset") or req_offset),
                        "items": found["items"],
                    }
            else:
                resp = {"status": "error", "reason": f"unknown op: {op}", "items": []}
            conn.sendall(json.dumps(resp, ensure_ascii=False).encode("utf-8") + b"\n")
        except Exception as exc:  # noqa: BLE001
            try:
                err = {"status": "error", "reason": f"{type(exc).__name__}: {str(exc)[:180]}", "items": []}
                conn.sendall(json.dumps(err, ensure_ascii=False).encode("utf-8") + b"\n")
            except OSError:
                pass
        finally:
            conn.close()

    runlog.write(f"vector-daemon started backend={rt.backend} model={rt.model_version}")
    try:
        while not stop_event.is_set():
            with state_lock:
                if time.monotonic() - last_used[0] > IDLE_TIMEOUT_S:
                    break
            try:
                conn, _ = server.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=handle_conn, args=(conn,), daemon=True).start()
    finally:
        server.close()
        try:
            if sock_path.exists():
                sock_path.unlink()
        except OSError:
            pass
        lock.release()
        runlog.write("vector-daemon stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(serve())
