#!/usr/bin/env python3
"""
Standalone native desktop application entry point for FinAIOS (Windows, Linux, macOS).
Bundles FastAPI backend + Alembic migrations + built React frontend (dist/),
stores encrypted workspace data cleanly in ~/.finai/, and launches a zero-terminal
native desktop application window powered by the OS webview runtime.
"""
import base64
import json
import os
import platform
import re
import secrets
import shutil
import socket
import sqlite3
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


def get_persistent_backup_path() -> Path:
    """Permanent Documents backup folder surviving app uninstall and reinstall."""
    backup_dir = Path.home() / "Documents" / "FinAIOS Backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    return backup_dir / "finaios_auto_backup.db"


def _count_db_users(sqlite_file: Path) -> int:
    if not sqlite_file.is_file():
        return 0
    try:
        conn = sqlite3.connect(str(sqlite_file))
        try:
            row = conn.execute("SELECT COUNT(*) FROM users").fetchone()
            return int(row[0]) if row else 0
        finally:
            conn.close()
    except Exception:
        return 0


def _sqlite_safe_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    src_conn = sqlite3.connect(str(src))
    dst_conn = sqlite3.connect(str(dst))
    try:
        src_conn.backup(dst_conn)
        dst_conn.commit()
    finally:
        dst_conn.close()
        src_conn.close()
    _harden_posix_permissions(dst, 0o600)


def sync_persistent_backup(db_path: Path) -> None:
    """Save an automatic snapshot into Documents/FinAIOS Backups whenever user data exists."""
    try:
        if _count_db_users(db_path) > 0:
            _sqlite_safe_copy(db_path, get_persistent_backup_path())
    except Exception:
        pass


def prepare_user_workspace(bundle_root: Path) -> tuple[Path, Path]:
    data_dir = Path.home() / ".finai"
    data_dir.mkdir(parents=True, exist_ok=True)
    _harden_posix_permissions(data_dir, 0o700)

    db_path = data_dir / "finai.db"
    backup_path = get_persistent_backup_path()
    # Auto-restore user database after reinstall if active DB is fresh/empty while a phone/system backup exists
    if (not db_path.exists() or _count_db_users(db_path) == 0) and _count_db_users(backup_path) > 0:
        try:
            _sqlite_safe_copy(backup_path, db_path)
        except Exception:
            pass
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


DEFAULT_WINDOW_PREFS = {
    "launch_mode": "fullscreen",
    "frameless": False,
    "ui_skin": "auto",
    "density": "comfortable",
}


def detect_host_system() -> dict:
    raw = sys.platform.lower()
    if raw.startswith("win"):
        host_os = "windows"
        label = "Windows"
        desktop_env = "Windows DWM"
    elif raw == "darwin":
        host_os = "macos"
        label = "macOS"
        desktop_env = "Apple Aqua"
    else:
        host_os = "linux"
        label = "Linux"
        desktop_env = os.environ.get("XDG_CURRENT_DESKTOP") or os.environ.get("DESKTOP_SESSION") or "Linux Desktop"

    return {
        "os": host_os,
        "platform_label": label,
        "release": platform.release(),
        "arch": platform.machine(),
        "desktop_env": desktop_env,
    }


def load_window_preferences(data_dir: Path) -> dict:
    prefs = dict(DEFAULT_WINDOW_PREFS)
    prefs_file = data_dir / "window.json"
    if prefs_file.is_file():
        try:
            loaded = json.loads(prefs_file.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                if loaded.get("launch_mode") in {"fullscreen", "maximized", "windowed"}:
                    prefs["launch_mode"] = loaded["launch_mode"]
                if isinstance(loaded.get("frameless"), bool):
                    prefs["frameless"] = loaded["frameless"]
                if loaded.get("ui_skin") in {"auto", "windows", "macos", "linux"}:
                    prefs["ui_skin"] = loaded["ui_skin"]
                if loaded.get("density") in {"compact", "comfortable", "spacious"}:
                    prefs["density"] = loaded["density"]
        except Exception:
            pass
    return prefs


def save_window_preferences(data_dir: Path, patch: dict) -> dict:
    prefs = load_window_preferences(data_dir)
    if isinstance(patch, dict):
        if patch.get("launch_mode") in {"fullscreen", "maximized", "windowed"}:
            prefs["launch_mode"] = patch["launch_mode"]
        if isinstance(patch.get("frameless"), bool):
            prefs["frameless"] = patch["frameless"]
        if patch.get("ui_skin") in {"auto", "windows", "macos", "linux"}:
            prefs["ui_skin"] = patch["ui_skin"]
        if patch.get("density") in {"compact", "comfortable", "spacious"}:
            prefs["density"] = patch["density"]
    prefs_file = data_dir / "window.json"
    prefs_file.write_text(json.dumps(prefs, indent=2), encoding="utf-8")
    _harden_posix_permissions(prefs_file, 0o600)
    return prefs


class DesktopBridge:
    """Native OS integration & borderless/fullscreen window controls for FinAIOS."""

    def __init__(self, data_dir: Path, prefs: dict):
        self._data_dir = data_dir
        self._prefs = dict(prefs)
        self._system = detect_host_system()
        self._window = None
        self._is_fullscreen = prefs.get("launch_mode") == "fullscreen"
        self._is_maximized = prefs.get("launch_mode") == "maximized"

    def attach_window(self, window) -> None:
        self._window = window

    def get_system_profile(self) -> dict:
        return {
            **self._system,
            **self._prefs,
            "is_fullscreen": self._is_fullscreen,
            "is_maximized": self._is_maximized,
            "is_native_shell": True,
        }

    def toggle_fullscreen(self) -> dict:
        if self._window is not None:
            try:
                self._window.toggle_fullscreen()
                self._is_fullscreen = not self._is_fullscreen
            except Exception:
                pass
        return self.get_system_profile()

    def set_fullscreen(self, enabled: bool) -> dict:
        want = bool(enabled)
        if self._window is not None and want != self._is_fullscreen:
            try:
                self._window.toggle_fullscreen()
                self._is_fullscreen = want
            except Exception:
                pass
        return self.get_system_profile()

    def minimize(self) -> bool:
        if self._window is not None:
            try:
                self._window.minimize()
                return True
            except Exception:
                pass
        return False

    def toggle_maximize(self) -> dict:
        if self._window is not None:
            try:
                if self._is_fullscreen:
                    self._window.toggle_fullscreen()
                    self._is_fullscreen = False
                elif self._is_maximized:
                    self._window.restore()
                    self._is_maximized = False
                else:
                    self._window.maximize()
                    self._is_maximized = True
            except Exception:
                pass
        return self.get_system_profile()

    def close(self) -> bool:
        if self._window is not None:
            try:
                self._window.destroy()
                return True
            except Exception:
                pass
        return False

    def update_window_preferences(self, patch: dict) -> dict:
        self._prefs = save_window_preferences(self._data_dir, patch or {})
        if isinstance(patch, dict) and "launch_mode" in patch:
            if patch["launch_mode"] == "fullscreen":
                return self.set_fullscreen(True)
            if self._is_fullscreen:
                self.set_fullscreen(False)
        return self.get_system_profile()

    def check_for_updates(self, force: bool = False) -> dict:
        try:
            from app.api.v1.endpoints.system import fetch_latest_release

            return fetch_latest_release(force=bool(force))
        except Exception as exc:
            return {
                "current_version": "1.1.5",
                "latest_version": "1.1.5",
                "update_available": False,
                "checked_offline": True,
                "error": str(exc),
            }

    def install_update(self) -> dict:
        try:
            from app.api.v1.endpoints.system import fetch_latest_release, start_background_update

            info = fetch_latest_release(force=True)
            if not info.get("update_available") or not info.get("download_url"):
                return {
                    "started": False,
                    "target_version": info.get("latest_version", "1.1.5"),
                    "message": "FinAIOS is already up to date.",
                    "status": "idle",
                    "progress": 0,
                }
            return start_background_update(info)
        except Exception as exc:
            return {
                "started": False,
                "target_version": "1.1.5",
                "message": str(exc),
                "status": "failed",
                "error": str(exc),
            }

    def get_update_status(self) -> dict:
        try:
            from app.api.v1.endpoints.system import get_install_status

            return get_install_status()
        except Exception as exc:
            return {"status": "idle", "progress": 0, "error": str(exc)}

    def open_external_url(self, url: str) -> bool:
        try:
            if url and str(url).startswith(("https://", "http://")):
                webbrowser.open(str(url))
                return True
        except Exception:
            pass
        return False

    def save_download_file(self, filename: str, base64_data: str) -> dict:
        """Persist exported CSV, PDF, or DB backups directly into the user's OS Downloads folder."""
        safe_name = Path(str(filename or "finaios_download.dat")).name.strip() or "finaios_download.dat"
        downloads_dir = Path.home() / "Downloads"
        if sys.platform.startswith("win"):
            try:
                import winreg

                with winreg.OpenKey(
                    winreg.HKEY_CURRENT_USER,
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
                ) as key:
                    raw_dl, _ = winreg.QueryValueEx(key, "{374DE290-123F-4565-9164-39C4925E467B}")
                    expanded = os.path.expandvars(str(raw_dl))
                    if expanded:
                        downloads_dir = Path(expanded)
            except Exception:
                pass
        downloads_dir.mkdir(parents=True, exist_ok=True)
        dest = downloads_dir / safe_name
        counter = 1
        stem = Path(safe_name).stem
        suffix = Path(safe_name).suffix
        while dest.exists():
            dest = downloads_dir / f"{stem} ({counter}){suffix}"
            counter += 1
        raw_bytes = base64.b64decode(base64_data)
        dest.write_bytes(raw_bytes)
        return {"saved": True, "path": str(dest), "filename": dest.name}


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

    win_prefs = load_window_preferences(data_dir)
    win_prefs["frameless"] = False
    bridge = DesktopBridge(data_dir, win_prefs)
    launch_mode = win_prefs.get("launch_mode", "fullscreen")
    use_frameless = False

    launched_native = False
    try:
        import webview

        window = webview.create_window(
            "FinAIOS",
            url=app_url,
            width=1366,
            height=860,
            min_size=(960, 640),
            frameless=use_frameless,
            easy_drag=False,
            fullscreen=(launch_mode == "fullscreen"),
            maximized=(launch_mode == "maximized"),
            js_api=bridge,
            background_color="#0f172a",
        )
        bridge.attach_window(window)
        start_kwargs = {}
        if sys.platform.startswith("linux"):
            for cand in (
                bundle_root / "assets" / "icons" / "finaios-512.png",
                Path("/usr/share/icons/hicolor/512x512/apps/finaios.png"),
            ):
                if cand.is_file():
                    start_kwargs["icon"] = str(cand)
                    break
        webview.start(**start_kwargs)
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
    sync_persistent_backup(db_path)


if __name__ == "__main__":
    main()
