#!/usr/bin/env python3
"""
Standalone cross-platform executable entry point for FinAI.
Bundles FastAPI backend + Alembic migrations + built React frontend (dist/)
and stores user workspace data cleanly in ~/.finai/.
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
import webbrowser
from pathlib import Path


def get_bundle_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


def find_free_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _harden_posix_permissions(path: Path, mode: int) -> None:
    if os.name == "posix" and path.exists():
        try:
            os.chmod(path, mode)
        except OSError:
            pass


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
                f"APP_ENV=production\nDEBUG=False\n"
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


def _find_chromium_app_binary() -> str | None:
    candidates = [
        "msedge",
        "microsoft-edge",
        "chrome",
        "google-chrome",
        "chromium",
        "chromium-browser",
        "brave-browser",
    ]
    for name in candidates:
        found = shutil.which(name)
        if found:
            return found

    if os.name == "nt":
        win_paths = [
            Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            Path(os.environ.get("ProgramFiles", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
            Path(os.environ.get("ProgramFiles", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
            Path(os.environ.get("ProgramFiles(x86)", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        ]
        for p in win_paths:
            if p.is_file():
                return str(p)
    elif sys.platform == "darwin":
        mac_paths = [
            Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            Path("/Applications/Chromium.app/Contents/MacOS/Chromium"),
        ]
        for p in mac_paths:
            if p.is_file():
                return str(p)
    return None


def open_browser_when_ready(url: str) -> None:
    # Wait briefly until uvicorn binds the local socket before opening desktop UI.
    deadline = time.time() + 10.0
    port = int(url.rsplit(":", 1)[-1].split("/", 1)[0])
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                break
        time.sleep(0.25)

    browser_bin = _find_chromium_app_binary()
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
    os.chdir(str(data_dir))

    run_migrations(bundle_root, db_path)

    port = int(os.environ.get("FINAI_PORT", find_free_port(8000)))
    base_url = f"http://127.0.0.1:{port}"
    app_url = f"{base_url}/login"
    print(f"FinAIOS desktop workspace running at {app_url}")
    print(f"Local encrypted workspace: {data_dir}")
    print("Close this window or press Ctrl+C to stop.")

    if os.environ.get("FINAI_NO_BROWSER") != "1":
        threading.Thread(target=open_browser_when_ready, args=(app_url,), daemon=True).start()

    import uvicorn
    from app.main import app as fastapi_app

    uvicorn.run(fastapi_app, host="127.0.0.1", port=port, log_level="info")


if __name__ == "__main__":
    main()
