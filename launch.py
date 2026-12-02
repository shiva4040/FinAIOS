#!/usr/bin/env python3
"""
Cross-platform one-command launcher for FinAI (Windows, Linux, macOS).
Sets up a local Python virtual environment if needed, prepares backend/.env,
runs Alembic migrations, and launches FinAI at http://127.0.0.1:8000.
"""
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
VENV_DIR = BACKEND_DIR / ".venv"


def get_venv_python() -> Path:
    if os.name == "nt":
        return VENV_DIR / "Scripts" / "python.exe"
    return VENV_DIR / "bin" / "python"


def _harden_posix_permissions(path: Path, mode: int) -> None:
    if os.name == "posix" and path.exists():
        try:
            os.chmod(path, mode)
        except OSError:
            pass


def ensure_env_file() -> None:
    env_file = BACKEND_DIR / ".env"
    example_file = BACKEND_DIR / ".env.example"
    if not env_file.exists() and example_file.exists():
        shutil.copyfile(example_file, env_file)
        # Default to local SQLite and a per-install random JWT secret when running standalone
        text = env_file.read_text(encoding="utf-8")
        text = (
            text.replace("APP_ENV=development", "APP_ENV=production")
            .replace("DEBUG=True", "DEBUG=False")
            .replace(
                "postgresql+asyncpg://finai_user:finai_password@localhost:5432/finai_db",
                "sqlite+aiosqlite:///./finai.db",
            )
            .replace(
                "postgresql+psycopg://finai_user:finai_password@localhost:5432/finai_db",
                "sqlite:///./finai.db",
            )
        )
        secret = secrets.token_urlsafe(48)
        if re.search(r"^JWT_SECRET_KEY=.*$", text, flags=re.MULTILINE):
            text = re.sub(
                r"^JWT_SECRET_KEY=.*$",
                f"JWT_SECRET_KEY={secret}",
                text,
                flags=re.MULTILINE,
            )
        else:
            text = text.rstrip() + f"\nJWT_SECRET_KEY={secret}\n"
        env_file.write_text(text, encoding="utf-8")
        _harden_posix_permissions(env_file, 0o600)
        print("[FinAI] Created backend/.env with local SQLite and unique cryptographic JWT key.")


def ensure_venv() -> Path:
    venv_py = get_venv_python()
    if not venv_py.exists():
        print("[FinAI] Creating isolated Python virtual environment...")
        subprocess.run([sys.executable, "-m", "venv", str(VENV_DIR)], check=True)
        print("[FinAI] Installing backend dependencies...")
        subprocess.run(
            [str(venv_py), "-m", "pip", "install", "--upgrade", "pip"],
            check=True,
        )
        subprocess.run(
            [str(venv_py), "-m", "pip", "install", "-r", str(BACKEND_DIR / "requirements.txt")],
            check=True,
        )
    return venv_py


def open_browser_later(url: str) -> None:
    time.sleep(2.5)
    try:
        webbrowser.open(url)
    except Exception:
        pass


def main() -> None:
    ensure_env_file()
    venv_py = ensure_venv()

    print("[FinAI] Applying database migrations...")
    subprocess.run([str(venv_py), "-m", "alembic", "upgrade", "head"], cwd=str(BACKEND_DIR), check=True)

    url = "http://127.0.0.1:8000/login"
    print(f"[FinAI] Starting FinAI server at {url} ...")
    threading.Thread(target=open_browser_later, args=(url,), daemon=True).start()

    subprocess.run(
        [str(venv_py), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=str(BACKEND_DIR),
        check=True,
    )


if __name__ == "__main__":
    main()
