"""Build just the native payload using the pinned Hermes desktop toolchain."""

import json
import os
from pathlib import Path
import subprocess
import sys


def _force_utf8_stdio():
    # Upstream desktop_toolchain launches the cached Python with -I, which ignores
    # PYTHONUTF8/PYTHONIOENCODING. Reconfigure stdio in-process so Windows cp1252
    # consoles do not crash printing progress arrows such as "\u2192".
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass


def stage(source, work, cache, out, commit):
    _force_utf8_stdio()
    # Called inside the upstream PM interpreter with isolated HOME and tool store.
    from scripts.bundles.desktop_toolchain import prepare_tools
    from scripts.bundles.native import finish_native, prepare_native
    from scripts.build.icon_environment import prepare_icon_environment

    _, node, env = prepare_tools(source, work, cache, os.environ)
    uv_cache = Path(env["UV_CACHE_DIR"])
    prepared = prepare_native(out=out, ref=commit, source=source, cache=uv_cache,
                              tools=cache / "tools", env=env)
    icons = work / "icons"
    frontends = {name: work / name for name in ("tui", "web", "webapp")}

    def run(*args):
        subprocess.run(args, cwd=source, env=env, check=True, stdin=subprocess.DEVNULL)

    # The Webapp uses Desktop's JS dependencies. Its native Electron binary is
    # unnecessary here, just as in the upstream build-webapp.mjs entry point.
    run(node, Path(__file__).with_name("prepare-hermes-web.mjs"), uv_cache.resolve().name)
    icon_python = prepare_icon_environment(source, work / "icon-env", cache / "python/build")
    run(icon_python, "-I", source / "scripts/generate_icons.py", "--source", source, "--out", icons)
    for name, product in frontends.items():
        extra = ["--icons", icons] if name == "web" else []
        run(node, f"scripts/build/{name}.mjs", "--source", source, "--out", product, *extra)
    return finish_native(prepared, frontends)


if __name__ == "__main__":
    _force_utf8_stdio()
    worker = sys.argv[1] == "--request"
    request = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")) if worker else sys.argv[1:]
    source, work, cache, out = [Path(p).resolve() for p in request[:4]]
    sys.path.insert(0, str(source))
    if worker:
        sys.exit(stage(source, work, cache, out, request[4]))
    from scripts.bundles.desktop_toolchain import run_preparation

    work.mkdir(parents=True, exist_ok=True)
    spec = work / "build.json"
    spec.write_text(json.dumps(request), encoding="utf-8")
    sys.exit(run_preparation(source, work, cache, spec, worker=Path(__file__).resolve()))
