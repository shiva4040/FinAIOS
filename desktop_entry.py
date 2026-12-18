#!/usr/bin/env python3
"""
Instant-launch native desktop shell for FinAIOS (Windows, Linux, macOS).
Routes strictly to the live online cloud application (https://shiva404.in) and
Render backend (https://finaios.onrender.com) with zero local server or port 8000.
"""
import base64
import json
import os
import platform
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

APP_VERSION = "2.2.10"
GITHUB_REPO = "shiva4040/finAI"
CLOUD_APP_URL = os.environ.get("FINAI_APP_URL", "https://finaios.vercel.app/login?desktop=1")
CLOUD_API_URL = os.environ.get("FINAI_API_URL", "https://finaios.onrender.com")

_INSTALL_LOCK = threading.Lock()
_INSTALL_STATE: dict = {
    "status": "idle",
    "progress": 0,
    "downloaded_bytes": 0,
    "total_bytes": 0,
    "target_version": APP_VERSION,
    "asset_name": "",
    "message": "",
    "error": None,
    "download_url": None,
}
_UPDATE_CACHE: dict = {"ts": 0.0, "data": None}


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
    if sys.stdout is None or sys.stderr is None:
        log_file = open(data_dir / "finaios.log", "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file


def _ssl_context() -> ssl.SSLContext:
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def _parse_ver(v: str) -> tuple[int, ...]:
    clean = str(v).lstrip("vV").split("-")[0].strip()
    parts = []
    for p in clean.split("."):
        try:
            parts.append(int(p))
        except ValueError:
            parts.append(0)
    return tuple(parts)


def _detect_asset_name() -> str:
    plat = sys.platform.lower()
    if plat.startswith("win"):
        return "FinAIOS-Windows-x64.exe"
    if plat == "darwin":
        return "FinAIOS-macOS.dmg"
    return "FinAIOS-Linux-x64.deb"


def _set_install_state(**patch) -> dict:
    with _INSTALL_LOCK:
        _INSTALL_STATE.update(patch)
        return dict(_INSTALL_STATE)


def get_install_status() -> dict:
    with _INSTALL_LOCK:
        return dict(_INSTALL_STATE)


def _format_mb(num_bytes: int) -> str:
    return f"{num_bytes / (1024 * 1024):.1f} MB"


def fetch_latest_release(force: bool = False) -> dict:
    now = time.time()
    if not force and _UPDATE_CACHE["data"] and (now - _UPDATE_CACHE["ts"] < 120):
        return _UPDATE_CACHE["data"]

    asset_target = _detect_asset_name()
    default_resp = {
        "current_version": APP_VERSION,
        "latest_version": APP_VERSION,
        "update_available": False,
        "release_url": f"https://github.com/{GITHUB_REPO}/releases/latest",
        "release_notes": "FinAIOS is running the latest verified build.",
        "published_at": None,
        "created_at": None,
        "asset_name": asset_target,
        "download_url": None,
        "can_auto_install": True,
        "checked_offline": False,
    }

    req = urllib.request.Request(
        f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest",
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"FinAIOS/{APP_VERSION}",
            "Cache-Control": "no-cache",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8.0, context=_ssl_context()) as resp:
            if resp.status == 200:
                payload = json.loads(resp.read().decode("utf-8"))
                tag = str(payload.get("tag_name") or APP_VERSION).lstrip("vV")
                dl_url = None
                for a in payload.get("assets") or []:
                    if a.get("name") == asset_target:
                        dl_url = a.get("browser_download_url")
                        break
                if not dl_url:
                    dl_url = f"https://github.com/{GITHUB_REPO}/releases/download/v{tag}/{asset_target}"
                data = {
                    **default_resp,
                    "latest_version": tag,
                    "update_available": _parse_ver(tag) > _parse_ver(APP_VERSION),
                    "release_url": payload.get("html_url") or default_resp["release_url"],
                    "release_notes": (payload.get("body") or "")[:2400] or default_resp["release_notes"],
                    "published_at": payload.get("published_at"),
                    "created_at": payload.get("created_at"),
                    "download_url": dl_url,
                }
                _UPDATE_CACHE["ts"] = now
                _UPDATE_CACHE["data"] = data
                return data
    except Exception as exc:
        default_resp["checked_offline"] = True
        default_resp["error"] = str(exc)

    return default_resp


def _run_background_installer(download_url: str, asset_name: str, target_version: str = "") -> None:
    ver_label = f"v{target_version}" if target_version else "latest"
    _set_install_state(
        status="downloading",
        progress=0,
        downloaded_bytes=0,
        total_bytes=0,
        target_version=target_version or APP_VERSION,
        asset_name=asset_name,
        download_url=download_url,
        error=None,
        message=f"Connecting to download FinAIOS {ver_label}...",
    )
    try:
        tmp_dir = Path(tempfile.gettempdir())
        part_target = tmp_dir / f"FinAIOS-AutoUpdate-{asset_name}.part"
        target = tmp_dir / f"FinAIOS-AutoUpdate-{asset_name}"
        req = urllib.request.Request(download_url, headers={"User-Agent": f"FinAIOS/{APP_VERSION}"})
        downloaded = 0
        with urllib.request.urlopen(req, timeout=60.0, context=_ssl_context()) as resp:
            total = int(resp.headers.get("Content-Length") or 0)
            _set_install_state(
                total_bytes=total,
                message=f"Downloading {asset_name} (0.0 MB{f' / {_format_mb(total)}' if total else ''})...",
            )
            last_report = 0.0
            with part_target.open("wb") as fh:
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    fh.write(chunk)
                    downloaded += len(chunk)
                    now = time.monotonic()
                    if now - last_report >= 0.25 or (total and downloaded >= total):
                        pct = min(99, int((downloaded * 100) / total)) if total > 0 else 0
                        size_note = (
                            f"{_format_mb(downloaded)} / {_format_mb(total)} ({pct}%)"
                            if total > 0
                            else f"{_format_mb(downloaded)} downloaded"
                        )
                        _set_install_state(
                            downloaded_bytes=downloaded,
                            total_bytes=total,
                            progress=pct,
                            message=f"Downloading FinAIOS {ver_label}: {size_note}",
                        )
                        last_report = now

        if downloaded < 100_000:
            raise RuntimeError("Downloaded installer file was incomplete.")

        part_target.replace(target)
        _set_install_state(
            status="installing",
            progress=100,
            downloaded_bytes=downloaded,
            total_bytes=total or downloaded,
            message=f"Download complete! Launching FinAIOS {ver_label} installer...",
        )

        if sys.platform.startswith("win") and asset_name.endswith(".exe"):
            # Launch the Inno Setup installer directly without cmd.exe / start "" quoting
            flags = getattr(subprocess, "DETACHED_PROCESS", 0x00000008) | getattr(
                subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200
            )
            try:
                subprocess.Popen(
                    [
                        str(target),
                        "/CLOSEAPPLICATIONS",
                        "/FORCECLOSEAPPLICATIONS",
                        "/NORESTART",
                    ],
                    creationflags=flags,
                    close_fds=True,
                )
            except Exception:
                os.startfile(str(target))
            time.sleep(1.0)
            os._exit(0)
        elif sys.platform.startswith("linux") and asset_name.endswith(".deb"):
            subprocess.Popen(["pkexec", "dpkg", "-i", str(target)])
            _set_install_state(status="completed", progress=100, message=f"Installer launched for {asset_name}.")
        elif sys.platform == "darwin" and asset_name.endswith(".dmg"):
            subprocess.Popen(["open", str(target)])
            _set_install_state(status="completed", progress=100, message=f"Mounted {asset_name}.")
        else:
            _set_install_state(status="completed", progress=100, message=f"Saved update package to {target}.")
    except Exception as exc:
        _set_install_state(
            status="failed",
            error=str(exc),
            message=f"Download failed: {exc}. Use Direct Download below.",
        )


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
    "launch_mode": "maximized",
    "frameless": False,
    "ui_skin": "auto",
    "density": "comfortable",
}


def detect_host_system() -> dict:
    raw = sys.platform.lower()
    if raw.startswith("win"):
        host_os, label, desktop_env = "windows", "Windows", "Windows DWM"
    elif raw == "darwin":
        host_os, label, desktop_env = "macos", "macOS", "Apple Aqua"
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
        if patch.get("ui_skin") in {"auto", "windows", "macos", "linux"}:
            prefs["ui_skin"] = patch["ui_skin"]
        if patch.get("density") in {"compact", "comfortable", "spacious"}:
            prefs["density"] = patch["density"]
    prefs_file = data_dir / "window.json"
    prefs_file.write_text(json.dumps(prefs, indent=2), encoding="utf-8")
    _harden_posix_permissions(prefs_file, 0o600)
    return prefs


class DesktopBridge:
    """Native OS integration & window controls pointing purely to FinAIOS Cloud."""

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
            "cloud_url": CLOUD_API_URL,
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
        return fetch_latest_release(force=bool(force))

    def install_update(self) -> dict:
        current = get_install_status()
        if current["status"] in ("downloading", "installing"):
            return {
                "started": True,
                "target_version": current.get("target_version") or APP_VERSION,
                "message": current.get("message") or "Download already in progress...",
                "status": current["status"],
                "progress": current.get("progress", 0),
            }
        info = fetch_latest_release(force=True)
        if not info.get("update_available") or not info.get("download_url"):
            return {
                "started": False,
                "target_version": info.get("latest_version", APP_VERSION),
                "message": "FinAIOS is already up to date.",
                "status": "idle",
                "progress": 0,
            }
        _set_install_state(
            status="downloading",
            progress=0,
            downloaded_bytes=0,
            total_bytes=0,
            target_version=info["latest_version"],
            asset_name=info["asset_name"],
            download_url=info.get("download_url"),
            error=None,
            message=f"Starting download for FinAIOS v{info['latest_version']}...",
        )
        threading.Thread(
            target=_run_background_installer,
            args=(info["download_url"], info["asset_name"], info["latest_version"]),
            daemon=True,
        ).start()
        return {
            "started": True,
            "target_version": info["latest_version"],
            "message": f"Downloading FinAIOS v{info['latest_version']}...",
            "status": "downloading",
            "progress": 0,
        }

    def get_update_status(self) -> dict:
        return get_install_status()

    def open_external_url(self, url: str) -> bool:
        try:
            if url and str(url).startswith(("https://", "http://")):
                webbrowser.open(str(url))
                return True
        except Exception:
            pass
        return False

    def _bring_to_front(self) -> None:
        if self._window is not None:
            try:
                self._window.restore()
            except Exception:
                pass
        if sys.platform.startswith("win"):
            try:
                import ctypes

                user32 = ctypes.windll.user32
                form = getattr(self._window, "native", None)
                hwnd = form.Handle.ToInt32() if form is not None else 0
                if hwnd:
                    user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                    user32.SetForegroundWindow(hwnd)
            except Exception:
                pass

    def start_google_oauth(self, auth_url: str) -> bool:
        """Open Google OAuth in the user's normal default browser via a local loopback callback."""
        try:
            prev_server = getattr(self, "_oauth_server", None)
            if prev_server is not None:
                try:
                    prev_server.shutdown()
                    prev_server.server_close()
                except Exception:
                    pass
                self._oauth_server = None
            tok_file = self._data_dir / "oauth_tokens.json"
            if tok_file.exists():
                tok_file.unlink()
        except Exception:
            pass

        target_url = str(auth_url or "")
        try:
            from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
            from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

            data_dir = self._data_dir
            bridge_ref = self

            class _OAuthCallbackHandler(BaseHTTPRequestHandler):
                def log_message(self, format, *args):
                    return

                def do_GET(self):
                    if self.path.startswith("/favicon.ico"):
                        self.send_response(204)
                        self.end_headers()
                        return
                    html = (
                        "<!doctype html><html><head><meta charset='utf-8'/>"
                        "<title>FinAIOS — Signed in</title>"
                        "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;"
                        "justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}"
                        ".card{background:#1e293b;border:1px solid rgba(255,255,255,.12);border-radius:16px;"
                        "padding:28px 32px;max-width:420px;text-align:center}"
                        "h2{margin:0 0 8px;color:#fff;font-size:20px}p{margin:0;color:#94a3b8;font-size:14px}"
                        "</style></head><body><div class='card'><h2 id='t'>Completing FinAIOS sign-in...</h2>"
                        "<p id='s'>You can safely close this tab.</p></div><script>"
                        "(function(){var h=new URLSearchParams((location.hash||'').replace(/^#/,''));"
                        "var q=new URLSearchParams(location.search||'');"
                        "var payload={access_token:h.get('google_access_token')||q.get('google_access_token'),"
                        "refresh_token:h.get('google_refresh_token')||q.get('google_refresh_token'),"
                        "error:h.get('google_error')||q.get('google_error')};"
                        "var body=JSON.stringify(payload);"
                        "fetch('/oauth-save',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},"
                        "body:body}).catch(function(){if(navigator.sendBeacon){navigator.sendBeacon('/oauth-save',new Blob([body],{type:'application/json'}));}})"
                        ".finally(function(){"
                        "document.getElementById('t').textContent=payload.error?'Sign-in cancelled':'Signed in with Google!';"
                        "document.getElementById('s').textContent='Returning to FinAIOS... You can close this tab.';"
                        "setTimeout(function(){window.close();},450);});})();</script></body></html>"
                    ).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(html)))
                    self.end_headers()
                    self.wfile.write(html)

                def do_POST(self):
                    length = int(self.headers.get("Content-Length") or 0)
                    raw = self.rfile.read(length) if length > 0 else b"{}"
                    try:
                        payload = json.loads(raw.decode("utf-8"))
                    except Exception:
                        payload = {}
                    if payload.get("access_token") or payload.get("error"):
                        tok_path = data_dir / "oauth_tokens.json"
                        tok_path.write_text(json.dumps(payload), encoding="utf-8")
                        _harden_posix_permissions(tok_path, 0o600)
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{"ok":true}')
                    threading.Thread(target=bridge_ref._bring_to_front, daemon=True).start()
                    def _delayed_stop(srv):
                        time.sleep(0.5)
                        try:
                            srv.shutdown()
                            srv.server_close()
                        except Exception:
                            pass
                    threading.Thread(target=_delayed_stop, args=(self.server,), daemon=True).start()

            server = ThreadingHTTPServer(("127.0.0.1", 0), _OAuthCallbackHandler)
            self._oauth_server = server
            port = server.server_address[1]
            threading.Thread(target=server.serve_forever, daemon=True).start()

            parsed = urlparse(target_url)
            qs = parse_qs(parsed.query, keep_blank_values=True)
            qs["redirect_to"] = [f"http://127.0.0.1:{port}/login"]
            target_url = urlunparse(parsed._replace(query=urlencode(qs, doseq=True)))
        except Exception:
            pass

        return self.open_external_url(target_url)

    def consume_oauth_tokens(self) -> dict | None:
        """Consume Google OAuth tokens delivered via finaios:// callback if present."""
        tok_file = self._data_dir / "oauth_tokens.json"
        if not tok_file.is_file():
            return None
        try:
            payload = json.loads(tok_file.read_text(encoding="utf-8"))
            tok_file.unlink(missing_ok=True)
            return payload if isinstance(payload, dict) else None
        except Exception:
            return None

    def save_download_file(self, filename: str, base64_data: str) -> dict:
        """Persist exported CSV, PDF, or snapshots directly into OS Downloads."""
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
        dest.write_bytes(base64.b64decode(base64_data))
        return {"saved": True, "path": str(dest), "filename": dest.name}


def _register_windows_uri_scheme() -> None:
    if not sys.platform.startswith("win"):
        return
    try:
        import winreg

        if getattr(sys, "frozen", False):
            cmd = f'"{Path(sys.executable).resolve()}" "%1"'
        else:
            cmd = f'"{Path(sys.executable).resolve()}" "{Path(__file__).resolve()}" "%1"'
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\finaios") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "URL:FinAIOS Protocol")
            winreg.SetValueEx(k, "URL Protocol", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\finaios\shell\open\command") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, cmd)
    except Exception:
        pass


def _bring_pid_window_to_front(pid: int) -> None:
    if not sys.platform.startswith("win") or pid <= 0:
        return
    try:
        import ctypes

        user32 = ctypes.windll.user32
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def _cb(hwnd, _lparam):
            proc_id = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(proc_id))
            if proc_id.value == pid and user32.IsWindowVisible(hwnd):
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                user32.SetForegroundWindow(hwnd)
                return False
            return True

        user32.EnumWindows(WNDENUMPROC(_cb), 0)
    except Exception:
        pass


def _is_pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        if sys.platform.startswith("win"):
            import ctypes
            handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
            if handle:
                ctypes.windll.kernel32.CloseHandle(handle)
                return True
            return False
        os.kill(pid, 0)
        return True
    except Exception:
        return False


def _parse_oauth_deep_link(uri: str) -> dict:
    from urllib.parse import parse_qs, urlparse

    parsed = urlparse(uri)
    q = parse_qs(parsed.query or "")
    f = parse_qs(parsed.fragment or "")
    merged = {**q, **f}
    return {
        "access_token": (merged.get("google_access_token") or [None])[0],
        "refresh_token": (merged.get("google_refresh_token") or [None])[0],
        "error": (merged.get("google_error") or [None])[0],
    }


def main() -> None:
    data_dir = Path.home() / ".finai"
    data_dir.mkdir(parents=True, exist_ok=True)
    _harden_posix_permissions(data_dir, 0o700)
    _setup_windowed_stdio(data_dir)

    if os.environ.get("FINAI_NO_BROWSER") == "1":
        print(f"FinAIOS v{APP_VERSION} cloud shell ready -> {CLOUD_APP_URL} (API: {CLOUD_API_URL})")
        return

    _register_windows_uri_scheme()
    pid_file = data_dir / "running.pid"
    launch_url = CLOUD_APP_URL

    if len(sys.argv) > 1 and str(sys.argv[1]).startswith("finaios://"):
        deep_uri = str(sys.argv[1])
        tokens = _parse_oauth_deep_link(deep_uri)
        if tokens.get("access_token") or tokens.get("error"):
            (data_dir / "oauth_tokens.json").write_text(json.dumps(tokens), encoding="utf-8")
            _harden_posix_permissions(data_dir / "oauth_tokens.json", 0o600)
        if pid_file.is_file():
            try:
                active_pid = int(pid_file.read_text(encoding="utf-8").strip())
                if active_pid != os.getpid() and _is_pid_alive(active_pid):
                    _bring_pid_window_to_front(active_pid)
                    return
            except Exception:
                pass
        if "#" in deep_uri:
            launch_url = f"{CLOUD_APP_URL.split('#')[0]}#{deep_uri.split('#', 1)[1]}"
        elif "?" in deep_uri:
            launch_url = f"https://finaios.vercel.app/login?{deep_uri.split('?', 1)[1]}"

    pid_file.write_text(str(os.getpid()), encoding="utf-8")
    bundle_root = get_bundle_root()
    win_prefs = load_window_preferences(data_dir)
    win_prefs["frameless"] = False
    bridge = DesktopBridge(data_dir, win_prefs)
    launch_mode = win_prefs.get("launch_mode", "fullscreen")

    launched_native = False
    try:
        if sys.platform.startswith("win"):
            # Auto-grant microphone inside FinAIOS desktop shell so the webpage URL popup doesn't appear
            existing_args = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "").strip()
            if "--use-fake-ui-for-media-stream" not in existing_args:
                os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
                    f"{existing_args} --use-fake-ui-for-media-stream".strip()
                )
        import webview

        window = webview.create_window(
            "FinAIOS",
            url=launch_url,
            width=1366,
            height=860,
            min_size=(960, 640),
            frameless=False,
            easy_drag=False,
            fullscreen=False,
            maximized=(launch_mode != "windowed"),
            js_api=bridge,
            background_color="#f8fafc",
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

        def _configure_desktop_webview(win):
            if not sys.platform.startswith("win"):
                return
            try:
                import time
                from System import Action
                import System.Windows.Forms as WinForms
                from Microsoft.Web.WebView2.Core import (
                    CoreWebView2PermissionState,
                    CoreWebView2ScriptDialogKind,
                )

                # Wait briefly for pywebview BrowserForm native handle
                form = None
                for _ in range(50):
                    form = getattr(win, "native", None)
                    if form is not None and getattr(form, "webview", None) is not None:
                        break
                    time.sleep(0.05)
                if form is None:
                    return

                def _bind_core_handlers():
                    wv = getattr(form, "webview", None)
                    if wv is None:
                        return

                    def _attach_to_core(core):
                        if core is None:
                            return
                        try:
                            core.Settings.AreDefaultScriptDialogsEnabled = False
                        except Exception:
                            pass

                        def _on_permission_requested(sender, args):
                            try:
                                uri = str(getattr(args, "Uri", "") or "")
                                if uri.startswith(
                                    (
                                        "https://finaios.vercel.app",
                                        "https://shiva404.in",
                                        "https://www.shiva404.in",
                                        "https://finaios.onrender.com",
                                        "http://localhost",
                                        "http://127.0.0.1",
                                    )
                                ):
                                    args.State = CoreWebView2PermissionState.Allow
                                    args.Handled = True
                            except Exception:
                                pass

                        def _on_script_dialog(sender, args):
                            try:
                                deferral = args.GetDeferral()
                                kind = args.Kind
                                msg = str(getattr(args, "Message", "") or "")
                                if kind == CoreWebView2ScriptDialogKind.Confirm:
                                    res = WinForms.MessageBox.Show(
                                        msg,
                                        "FinAIOS",
                                        WinForms.MessageBoxButtons.OKCancel,
                                        WinForms.MessageBoxIcon.Question,
                                    )
                                    if res == WinForms.DialogResult.OK:
                                        args.Accept()
                                else:
                                    WinForms.MessageBox.Show(
                                        msg,
                                        "FinAIOS",
                                        WinForms.MessageBoxButtons.OK,
                                        WinForms.MessageBoxIcon.Information,
                                    )
                                    args.Accept()
                                deferral.Complete()
                            except Exception:
                                pass

                        try:
                            core.PermissionRequested += _on_permission_requested
                            core.ScriptDialogOpening += _on_script_dialog
                        except Exception:
                            pass

                    if getattr(wv, "CoreWebView2", None) is not None:
                        _attach_to_core(wv.CoreWebView2)
                    else:
                        def _on_init(sender, args):
                            if getattr(args, "IsSuccess", False):
                                _attach_to_core(sender.CoreWebView2)

                        wv.CoreWebView2InitializationCompleted += _on_init

                form.Invoke(Action(_bind_core_handlers))
            except Exception as exc:
                print(f"WebView2 permission/dialog hook skipped: {exc}")

        webview.start(_configure_desktop_webview, window, **start_kwargs)
        launched_native = True
    except Exception as exc:
        print(f"Native desktop webview unavailable ({exc}); opening desktop fallback window.")
    finally:
        try:
            pid_file.unlink(missing_ok=True)
        except Exception:
            pass

    if not launched_native:
        _open_fallback_window(launch_url)


if __name__ == "__main__":
    main()
