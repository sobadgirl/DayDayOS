"""DayDayOS as a Hermes plugin: ``hermes daydayos [webapp]``.

The plugin folder carries the built web client (``dashboard/app``, which the gateway serves as the
plugin's static files) and the desktop shell sources. Everything generated (npm packages, the packaged
app) goes to ``<hermes root>/cache/daydayos``, which ``hermes backup``
leaves out, so a backup carries the plugin but not hundreds of megabytes of build output.
"""

from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parent
APP_NAME = "DayDayOS"
WEB_DIR = "dashboard/app"
WEB_PATH = "/dashboard-plugins/daydayos/app/index.html"


class LiteError(Exception):
    pass


def _hermes_root() -> Path:
    from hermes_constants import get_default_hermes_root
    return Path(get_default_hermes_root())


def _work_dir() -> Path:
    return _hermes_root() / "cache" / "daydayos"


def _fingerprint(*folders: str) -> str:
    digest = hashlib.sha256()
    for folder in folders:
        for path in sorted((PLUGIN_DIR / folder).rglob("*")):
            if path.is_file():
                digest.update(path.relative_to(PLUGIN_DIR).as_posix().encode())
                digest.update(path.read_bytes())
    return digest.hexdigest()


def _tool(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise LiteError(f"没有找到 {name}。请先安装 Node 22.12 或更高版本。")
    return found


def _check_node() -> None:
    version = subprocess.run([_tool("node"), "-p", "process.versions.node"], capture_output=True, text=True).stdout.strip()
    try:
        major, minor = (int(part) for part in version.split(".")[:2])
    except ValueError:
        raise LiteError("无法读取 Node 版本。") from None
    if (major, minor) < (22, 12):
        raise LiteError(f"需要 Node 22.12 或更高版本，当前是 {version}。")


def _run(label: str, command: list[str], cwd: Path, **env: str) -> None:
    print(f"\n==> {label}", flush=True)
    if subprocess.run(command, cwd=cwd, env={**os.environ, **env}, shell=(os.name == "nt")).returncode != 0:
        raise LiteError(f"{label}失败。")


def _stage() -> Path:
    """Copy the plugin's sources next to where npm may write, keeping previously installed packages."""
    if not (PLUGIN_DIR / WEB_DIR / "index.html").is_file():
        raise LiteError("插件缺少网页构建产物，请用 npm run plugin 重新生成插件。")
    work = _work_dir()
    shutil.rmtree(work / "dist", ignore_errors=True)
    shutil.copytree(PLUGIN_DIR / WEB_DIR, work / "dist")
    shutil.copytree(PLUGIN_DIR / "desktop", work / "desktop", dirs_exist_ok=True)
    return work


def _install_packages(desktop: Path) -> None:
    """``npm ci`` once per lockfile."""
    lock = hashlib.sha256((desktop / "package-lock.json").read_bytes()).hexdigest()
    marker = desktop / ".installed"
    if marker.is_file() and marker.read_text() == lock and (desktop / "node_modules").is_dir():
        return
    marker.unlink(missing_ok=True)
    _run("安装桌面依赖（首次会下载 Electron）", [_tool("npm"), "ci"], desktop)
    marker.write_text(lock)


def _app_path(work: Path) -> Path:
    arch = "-arm64" if platform.machine().lower() in ("arm64", "aarch64") else ""
    release = work / "desktop" / "release"
    if sys.platform == "darwin":
        return release / f"mac{arch}" / f"{APP_NAME}.app"
    if sys.platform == "win32":
        return release / f"win{arch}-unpacked" / f"{APP_NAME}.exe"
    return release / f"linux{arch}-unpacked" / "daydayos"


def _running(app: Path) -> bool:
    if sys.platform == "win32":
        out = subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {app.name}", "/NH"], capture_output=True, text=True).stdout
        return app.name.lower() in out.lower()
    executable = app / "Contents" / "MacOS" / APP_NAME if sys.platform == "darwin" else app
    return subprocess.run(["pgrep", "-f", str(executable)], capture_output=True).returncode == 0


def _desktop(args) -> None:
    work = _work_dir()
    app, stamp = _app_path(work), work / "desktop.stamp"
    wanted = _fingerprint(WEB_DIR, "desktop")
    current = app.exists() and stamp.is_file() and stamp.read_text() == wanted
    if args.rebuild or not current:
        if app.exists() and _running(app):
            raise LiteError("应用正在运行。请先退出 DayDayOS，再重新执行。")
        _check_node()
        _stage()
        _install_packages(work / "desktop")
        _run("打包应用", [_tool("npm"), "run", "pack"], work / "desktop", CSC_IDENTITY_AUTO_DISCOVERY="false")
        if not app.exists():
            raise LiteError(f"打包结束但没有找到应用：{app}")
        if sys.platform == "darwin":
            _run("本机临时签名", ["codesign", "--force", "--deep", "--sign", "-", str(app)], work)
        stamp.write_text(wanted)
    print(f"应用位置：{app}")
    if args.build_only:
        return
    if sys.platform == "darwin":
        subprocess.run(["open", str(app)], check=False)
    elif sys.platform == "win32":
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen([str(app)], creationflags=flags, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        subprocess.Popen([str(app)], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def _status(url: str) -> int:
    """HTTP status of a GET, or 0 when nothing answers."""
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
    except OSError:
        return 0


def _webapp(args) -> None:
    """The gateway serves the client; this checks that it does, starting Hermes if needed."""
    from gateway.webapp_listener import webapp_settings
    settings = webapp_settings(_hermes_root())
    if not settings.enabled:
        raise LiteError("Hermes 的 Web 访问没有开启。先执行：hermes config set webapp.enabled true，再重启 gateway。")
    port = settings.bind[1]
    host = settings.bind[0]
    local = "127.0.0.1" if host in ("0.0.0.0", "::", "127.0.0.1", "localhost") else f"[{host}]"
    origin = f"http://{local}:{port}"
    url = origin + WEB_PATH
    if _status(url) == 0:
        print("Hermes 没有在运行，正在后台启动…", flush=True)
        # Output is not echoed: without a sign-in provider it carries a one-use sign-in link.
        subprocess.run([_tool_hermes(), "webapp", "--no-open"], capture_output=True, timeout=600)
        for _ in range(30):
            if _status(url):
                break
            time.sleep(1)
    status = _status(url)
    if status == 0:
        raise LiteError(f"连接不上 {origin}。用 hermes webapp --status 查看原因。")
    if status != 200:
        raise LiteError(f"gateway 还没有提供 Lite 页面（HTTP {status}）。请确认已执行 hermes plugins enable daydayos，然后执行 hermes gateway restart。")
    try:
        with urllib.request.urlopen(origin + "/api/auth/providers", timeout=5) as response:
            signs_in = any(item.get("supports_password") for item in json.load(response).get("providers", []))
    except (OSError, ValueError, AttributeError):
        signs_in = False
    if not signs_in:
        print("提示：这个 Hermes 没有配置账号密码登录，Lite 目前只支持账号密码登录。")
    print(f"DayDayOS 网页版：{url}")
    if settings.public_url:
        print(f"其他设备：{settings.public_url.rstrip('/')}{WEB_PATH}")
    if not args.no_open:
        webbrowser.open(url)


def _tool_hermes() -> str:
    found = shutil.which("hermes")
    if not found:
        raise LiteError("没有找到 hermes 命令。请先启动 Hermes 后再试。")
    return found


def _setup(parser) -> None:
    parser.add_argument("--build-only", action="store_true", help="只构建桌面应用，不打开")
    parser.add_argument("--rebuild", action="store_true", help="即使没有变化也重新构建")
    modes = parser.add_subparsers(dest="lite_mode")
    web = modes.add_parser("webapp", help="打开由 Hermes gateway 提供的网页版")
    web.add_argument("--no-open", action="store_true", help="只打印地址，不打开浏览器")


def _handle(args) -> None:
    try:
        (_webapp if args.lite_mode == "webapp" else _desktop)(args)
    except LiteError as error:
        print(f"✗ {error}", file=sys.stderr)
        sys.exit(1)


_SYSTEM_PROMPT_HINT = """\
当前环境配套了 DayDayOS（连接 Hermes 原生后端的图形化 Web/桌面工作台，与官方客户端共享底层数据，并在文档、`.dbase` 数据库、BOT 标签与项目成员上增加了轻量本地约定）。
当用户询问 DayDayOS 功能/用法，或涉及 `.dbase`、文档 `_id` 与同名文件夹、编辑器语法、`ui_meta['daydayos']` 标签或 `projectMembers` 时，请先调用 `skill_view("daydayos:daydayos")` 查看总览与路由表，再按需加载对应的 `references/*.md`，勿凭空猜测。"""


def _skill_description(skill_md: Path) -> str:
    """Extract the one-line description from a SKILL.md YAML frontmatter block."""
    text = skill_md.read_text(encoding="utf-8-sig")
    if not text.startswith("---"):
        return ""
    for line in text.splitlines()[1:]:
        if line.strip() == "---":
            break
        if line.startswith("description:"):
            return line.split(":", 1)[1].strip().strip("\"'")
    return ""


def _register_skills(ctx) -> None:
    if not hasattr(ctx, "register_skill"):
        return
    skills_dir = PLUGIN_DIR / "skills"
    if not skills_dir.is_dir():
        return
    for child in sorted(skills_dir.iterdir()):
        skill_md = child / "SKILL.md"
        if child.is_dir() and skill_md.is_file():
            ctx.register_skill(child.name, skill_md, description=_skill_description(skill_md))


def register(ctx) -> None:
    ctx.register_cli_command(
        "daydayos",
        help="DayDayOS 桌面应用与网页版",
        setup_fn=_setup,
        handler_fn=_handle,
        description="不带子命令时构建（如需要）并打开桌面应用；webapp 子命令打开网页版。",
    )
    _register_skills(ctx)
    if hasattr(ctx, "register_system_prompt_section"):
        ctx.register_system_prompt_section("daydayos-context", _SYSTEM_PROMPT_HINT, position="after_memory")
