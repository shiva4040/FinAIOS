#!/usr/bin/env python3
"""
Standalone native desktop application entry point for FinAIOS (Windows, Linux, macOS).
Bundles FastAPI backend + Alembic migrations + built React frontend (dist/),
stores encrypted workspace data cleanly in ~/.finai/, and launches a zero-terminal
native desktop application window powered by the OS webview runtime.
"""
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path


def get_bundle_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


def _harden_posix_permissions(path: Path, mode: int) -> None:
    if os.name == "posix" and path.exists():
        try:
            os.chmod(path, mode)
        except OSError:
            pass


def _setup_windowed_stdio(data_dir: Path) -> None:
    """Under PyInstaller --windowed (--noconsole), sys.stdout/stderr may be None."""
    if sys.stdout is None or sys.stderr is None:
        log_file = open(data_dir / "finaios.log", "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file


def _inject_generated_jwt_secret(env_text: str) -> str:
    secret = secrets.token_urlsafe(48)
    if re.search(r"^JWT_SECRET_KEY=.*$", env_text, flags=re.MULTILINE):
        return re.sub(
            r"^JWT_SECRET_KEY=.*$",
            f"JWT_SECRET_KEY={secret}",
            env_text,
            flags=re.MULTILINE,
        )
    return env_text.rstrip() + f"\nJWT_SECRET_KEY={secret}\n"


def find_free_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def prepare_user_workspace(bundle_root: Path) -> tuple[Path, Path]:
    data_dir = Path.home() / ".finai"
    data_dir.mkdir(parents=True, exist_ok=True)
    _harden_posix_permissions(data_dir, 0o700)

    db_path = data_dir / "finai.db"
    db_posix = db_path.as_posix()

    env_path = data_dir / ".env"
    if not env_path.exists():
        example_src = bundle_root / "backend" / ".env.example"
        if not example_src.exists():
            example_src = bundle_root / ".env.example"
        if example_src.exists():
            text = example_src.read_text(encoding="utf-8")
            text = (
                text.replace("APP_ENV=development", "APP_ENV=production")
                .replace("DEBUG=True", "DEBUG=False")
                .replace("APP_NAME=FinAI\n", "APP_NAME=FinAIOS\n")
                .replace("APP_NAME=FinAI\r\n", "APP_NAME=FinAIOS\r\n")
                .replace(
                    "postgresql+asyncpg://finai_user:finai_password@localhost:5432/finai_db",
                    f"sqlite+aiosqlite:///{db_posix}",
                )
                .replace(
                    "postgresql+psycopg://finai_user:finai_password@localhost:5432/finai_db",
                    f"sqlite:///{db_posix}",
                )
            )
            text = _inject_generated_jwt_secret(text)
            env_path.write_text(text, encoding="utf-8")
        else:
            secret = secrets.token_urlsafe(48)
            env_path.write_text(
                f"APP_NAME=FinAIOS\nAPP_ENV=production\nDEBUG=False\n"
                f"JWT_SECRET_KEY={secret}\n"
                f"DATABASE_URL=sqlite+aiosqlite:///{db_posix}\n"
                f"DATABASE_SYNC_URL=sqlite:///{db_posix}\n",
                encoding="utf-8",
            )
    _harden_posix_permissions(env_path, 0o600)

    return data_dir, db_path


def run_migrations(bundle_root: Path, db_path: Path) -> None:
    from alembic import command
    from alembic.config import Config

    alembic_ini = bundle_root / "backend" / "alembic.ini"
    migrations_dir = bundle_root / "backend" / "migrations"
    if not alembic_ini.exists():
        alembic_ini = bundle_root / "alembic.ini"
        migrations_dir = bundle_root / "migrations"

    cfg = Config(str(alembic_ini))
    cfg.set_main_option("script_location", str(migrations_dir))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")
    command.upgrade(cfg, "head")
    _harden_posix_permissions(db_path, 0o600)


def _wait_until_server_ready(base_url: str, timeout: float = 20.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/health", timeout=2.0) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.2)
    return False


def _open_fallback_window(url: str) -> None:
    candidates = [
        "msedge",
        "microsoft-edge",
        "chrome",
        "google-chrome",
        "chromium",
        "chromium-browser",
        "brave-browser",
    ]
    browser_bin = None
    for name in candidates:
        found = shutil.which(name)
        if found:
            browser_bin = found
            break

    if not browser_bin and os.name == "nt":
        win_paths = [
            Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            Path(os.environ.get("ProgramFiles", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            Path(os.environ.get("ProgramFiles", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
            Path(os.environ.get("ProgramFiles(x86)", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        ]
        for p in win_paths:
            if p.is_file():
                browser_bin = str(p)
                break

    if browser_bin:
        try:
            subprocess.Popen(
                [browser_bin, f"--app={url}", "--new-window"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return
        except Exception:
            pass
    try:
        webbrowser.open(url)
    except Exception:
        pass


def main() -> None:
    bundle_root = get_bundle_root()
    backend_dir = bundle_root / "backend"
    if backend_dir.is_dir() and str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))

    dist_dir = bundle_root / "dist"
    if dist_dir.is_dir():
        os.environ["FINAI_DIST_DIR"] = str(dist_dir)

    data_dir, db_path = prepare_user_workspace(bundle_root)
    _setup_windowed_stdio(data_dir)
    os.chdir(str(data_dir))

    run_migrations(bundle_root, db_path)

    port = int(os.environ.get("FINAI_PORT", find_free_port(8000)))
    base_url = f"http://127.0.0.1:{port}"
    app_url = f"{base_url}/login?desktop=1"

    import uvicorn
    from app.main import app as fastapi_app

    # Run uvicorn with log_config=None so --windowed builds never fail on None sys.stderr.isatty()
    config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        log_config=None,
    )
    server = uvicorn.Server(config)

    if os.environ.get("FINAI_NO_BROWSER") == "1":
        print(f"FinAIOS headless server running at {base_url}")
        server.run()
        return

    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()
    _wait_until_server_ready(base_url, timeout=20.0)

    launched_native = False
    try:
        import webview

        webview.create_window(
            "FinAIOS",
            url=app_url,
            width=1280,
            height=820,
            min_size=(960, 640),
            background_color="#ffffff",
        )
        webview.start()
        launched_native = True
    except Exception as exc:
        print(f"Native desktop webview unavailable ({exc}); opening desktop fallback window.")

    if not launched_native:
        _open_fallback_window(app_url)
        try:
            while server_thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass

    server.should_exit = True
    server_thread.join(timeout=3.0)


if __name__ == "__main__":
    main()
