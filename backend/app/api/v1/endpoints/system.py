import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import certifi
import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.version import APP_VERSION, GITHUB_REPO
from app.db.database import async_engine
from app.models.user import User

router = APIRouter(prefix="/system", tags=["System & Auto-Updater"])

_CACHE: dict = {"ts": 0.0, "data": None}


def _parse_ver(v: str) -> tuple[int, ...]:
    clean = v.lstrip("vV").split("-")[0].strip()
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


def fetch_latest_release(force: bool = False) -> dict:
    now = time.time()
    if not force and _CACHE["data"] and (now - _CACHE["ts"] < 120):
        return _CACHE["data"]

    asset_target = _detect_asset_name()
    default_resp = {
        "current_version": APP_VERSION,
        "latest_version": APP_VERSION,
        "update_available": False,
        "release_url": f"https://github.com/{GITHUB_REPO}/releases/latest",
        "release_notes": "FinAIOS is running the latest verified build.",
        "asset_name": asset_target,
        "download_url": None,
        "can_auto_install": getattr(sys, "frozen", False) or sys.platform.startswith(("win", "linux", "darwin")),
        "checked_offline": False,
    }

    ca_bundle = certifi.where()
    try:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": f"FinAIOS/{APP_VERSION}",
            "Cache-Control": "no-cache",
        }
        with httpx.Client(timeout=8.0, verify=ca_bundle, follow_redirects=True) as client:
            resp = client.get(f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest", headers=headers)
            if resp.status_code == 200:
                payload = resp.json()
                tag = str(payload.get("tag_name") or APP_VERSION).lstrip("vV")
                assets = payload.get("assets") or []
                dl_url = None
                for a in assets:
                    if a.get("name") == asset_target:
                        dl_url = a.get("browser_download_url")
                        break
                if not dl_url:
                    dl_url = f"https://github.com/{GITHUB_REPO}/releases/download/v{tag}/{asset_target}"
                is_newer = _parse_ver(tag) > _parse_ver(APP_VERSION)
                data = {
                    **default_resp,
                    "latest_version": tag,
                    "update_available": is_newer,
                    "release_url": payload.get("html_url") or default_resp["release_url"],
                    "release_notes": (payload.get("body") or "")[:1200] or default_resp["release_notes"],
                    "download_url": dl_url,
                }
                _CACHE["ts"] = now
                _CACHE["data"] = data
                return data

        # Fallback without GitHub REST API rate limits via release redirect
        with httpx.Client(timeout=8.0, verify=ca_bundle, follow_redirects=False) as client:
            red = client.get(f"https://github.com/{GITHUB_REPO}/releases/latest", headers={"User-Agent": f"FinAIOS/{APP_VERSION}"})
            loc = red.headers.get("location") or ""
            if "/releases/tag/" in loc:
                tag = loc.rsplit("/", 1)[-1].lstrip("vV")
                is_newer = _parse_ver(tag) > _parse_ver(APP_VERSION)
                data = {
                    **default_resp,
                    "latest_version": tag,
                    "update_available": is_newer,
                    "release_url": f"https://github.com/{GITHUB_REPO}/releases/tag/v{tag}",
                    "release_notes": f"FinAIOS v{tag} is live on GitHub Releases.",
                    "download_url": f"https://github.com/{GITHUB_REPO}/releases/download/v{tag}/{asset_target}",
                }
                _CACHE["ts"] = now
                _CACHE["data"] = data
                return data
    except Exception:
        pass

    default_resp["checked_offline"] = True
    return default_resp


class UpdateCheckResponse(BaseModel):
    current_version: str
    latest_version: str
    update_available: bool
    release_url: str
    release_notes: str
    asset_name: str
    download_url: Optional[str] = None
    can_auto_install: bool
    checked_offline: bool = False


class UpdateInstallResponse(BaseModel):
    started: bool
    target_version: str
    message: str
    fallback_url: Optional[str] = None


def _run_background_installer(download_url: str, asset_name: str) -> None:
    try:
        tmp_dir = Path(tempfile.gettempdir())
        target = tmp_dir / f"FinAIOS-AutoUpdate-{asset_name}"
        with httpx.Client(timeout=120.0, verify=certifi.where(), follow_redirects=True) as client:
            with client.stream("GET", download_url, headers={"User-Agent": f"FinAIOS/{APP_VERSION}"}) as stream:
                stream.raise_for_status()
                with target.open("wb") as fh:
                    for chunk in stream.iter_bytes():
                        fh.write(chunk)

        if sys.platform.startswith("win") and asset_name.endswith(".exe"):
            cmd = (
                f'timeout /t 2 /nobreak >nul & start "" "{target}" '
                f'/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
            )
            subprocess.Popen(["cmd", "/c", cmd], creationflags=0x08000000)
            time.sleep(0.5)
            os._exit(0)
        elif sys.platform.startswith("linux") and asset_name.endswith(".deb"):
            subprocess.Popen(["pkexec", "dpkg", "-i", str(target)])
        elif sys.platform == "darwin" and asset_name.endswith(".dmg"):
            subprocess.Popen(["open", str(target)])
    except Exception:
        pass


@router.get("/updates", response_model=UpdateCheckResponse)
async def check_updates(
    force: bool = False,
    current_user: User = Depends(get_current_user),
):
    return UpdateCheckResponse(**fetch_latest_release(force=force))


@router.post("/updates/install", response_model=UpdateInstallResponse)
async def install_update(current_user: User = Depends(get_current_user)):
    info = fetch_latest_release(force=True)
    if not info["update_available"] or not info.get("download_url"):
        return UpdateInstallResponse(
            started=False,
            target_version=info["latest_version"],
            message=f"FinAIOS v{info['current_version']} is already up to date.",
            fallback_url=info.get("release_url"),
        )

    t = threading.Thread(
        target=_run_background_installer,
        args=(info["download_url"], info["asset_name"]),
        daemon=True,
    )
    t.start()
    return UpdateInstallResponse(
        started=True,
        target_version=info["latest_version"],
        message=f"Downloading and applying FinAIOS v{info['latest_version']} automatically...",
        fallback_url=info.get("release_url"),
    )


def _persistent_backup_file() -> Path:
    backup_dir = Path.home() / "Documents" / "FinAIOS Backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    return backup_dir / "finaios_auto_backup.db"


def _resolve_active_sqlite_path() -> Optional[Path]:
    url = str(settings.DATABASE_URL or "")
    if not url.startswith("sqlite"):
        return None
    if ":memory:" in url:
        return None
    raw = url.split("///", 1)[-1] if "///" in url else url.split(":", 1)[-1]
    p = Path(raw)
    if not p.is_absolute():
        p = (Path.cwd() / p).resolve()
    return p


def _sqlite_backup_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    src_conn = sqlite3.connect(str(src))
    dst_conn = sqlite3.connect(str(dst))
    try:
        src_conn.backup(dst_conn)
        dst_conn.commit()
    finally:
        dst_conn.close()
        src_conn.close()


def _inspect_sqlite_counts(db_file: Path) -> tuple[int, int]:
    if not db_file.is_file():
        return 0, 0
    conn = sqlite3.connect(str(db_file))
    try:
        u = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
        try:
            tx = int(conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0])
        except Exception:
            tx = 0
        return u, tx
    except Exception:
        return 0, 0
    finally:
        conn.close()


@router.get("/backup/status")
async def get_backup_status(current_user: User = Depends(get_current_user)):
    db_file = _resolve_active_sqlite_path()
    backup_file = _persistent_backup_file()
    if db_file and db_file.is_file():
        users_cnt, tx_cnt = _inspect_sqlite_counts(db_file)
        if users_cnt > 0:
            try:
                _sqlite_backup_copy(db_file, backup_file)
            except Exception:
                pass
        db_size = db_file.stat().st_size
    else:
        users_cnt, tx_cnt, db_size = 0, 0, 0

    b_exists = backup_file.is_file()
    b_size = backup_file.stat().st_size if b_exists else 0
    b_mtime = (
        datetime.fromtimestamp(backup_file.stat().st_mtime, tz=timezone.utc).isoformat()
        if b_exists
        else None
    )
    return {
        "db_path": str(db_file) if db_file else "in-memory",
        "backup_path": str(backup_file),
        "db_size_bytes": db_size,
        "backup_exists": b_exists,
        "backup_size_bytes": b_size,
        "backup_updated_at": b_mtime,
        "users_count": users_cnt,
        "transactions_count": tx_cnt,
        "auto_restore_supported": True,
    }


@router.get("/backup/download")
async def download_database_backup(current_user: User = Depends(get_current_user)):
    db_file = _resolve_active_sqlite_path()
    if not db_file or not db_file.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Local SQLite database not found.")

    tmp_snapshot = Path(tempfile.gettempdir()) / f"finaios-dl-{os.getpid()}.db"
    try:
        _sqlite_backup_copy(db_file, tmp_snapshot)
        _sqlite_backup_copy(db_file, _persistent_backup_file())
        data = tmp_snapshot.read_bytes()
    finally:
        if tmp_snapshot.exists():
            tmp_snapshot.unlink(missing_ok=True)

    return Response(
        content=data,
        media_type="application/x-sqlite3",
        headers={"Content-Disposition": 'attachment; filename="FinAIOS-Database-Backup.db"'},
    )


@router.post("/backup/restore")
async def restore_database_backup(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    raw = await file.read()
    if len(raw) < 100 or not raw.startswith(b"SQLite format 3\x00"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid SQLite backup (.db) file.")
    if len(raw) > 250 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Backup file exceeds 250 MB.")

    db_file = _resolve_active_sqlite_path()
    if not db_file:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Active database does not support file restore.")

    tmp_upload = Path(tempfile.gettempdir()) / f"finaios-restore-{os.getpid()}.db"
    try:
        tmp_upload.write_bytes(raw)
        chk_conn = sqlite3.connect(str(tmp_upload))
        try:
            integrity = chk_conn.execute("PRAGMA integrity_check").fetchone()
            if not integrity or str(integrity[0]).lower() != "ok":
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="SQLite backup failed integrity check.")
            tables = {
                r[0]
                for r in chk_conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            if "users" not in tables or "transactions" not in tables:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Uploaded file is not a valid FinAIOS database backup.",
                )
        finally:
            chk_conn.close()

        await async_engine.dispose()
        _sqlite_backup_copy(tmp_upload, db_file)
        _sqlite_backup_copy(tmp_upload, _persistent_backup_file())
        users_cnt, tx_cnt = _inspect_sqlite_counts(db_file)
    finally:
        if tmp_upload.exists():
            tmp_upload.unlink(missing_ok=True)

    return {
        "restored": True,
        "users_count": users_cnt,
        "transactions_count": tx_cnt,
        "backup_path": str(_persistent_backup_file()),
        "message": f"Database restored cleanly ({users_cnt} account(s), {tx_cnt} transaction(s)). Please refresh or sign in.",
    }
