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
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.version import APP_VERSION, GITHUB_REPO
from app.db.database import async_engine
from app.db.session import get_db
from app.models.user import User
from sqlalchemy.ext.asyncio import AsyncSession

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


def _detect_asset_name(client_os: Optional[str] = None) -> str:
    plat = (client_os or "").strip().lower()
    if plat:
        if "android" in plat:
            return "FinAIOS-Android.apk"
        if "ios" in plat or "iphone" in plat or "ipad" in plat:
            return "FinAIOS-iOS.ipa"
        if "win" in plat:
            return "FinAIOS-Windows-x64.exe"
        if "mac" in plat or "darwin" in plat:
            return "FinAIOS-macOS.dmg"
        if "linux" in plat:
            return "FinAIOS-Linux-x64.deb"
    sys_plat = sys.platform.lower()
    if sys_plat.startswith("win"):
        return "FinAIOS-Windows-x64.exe"
    if sys_plat == "darwin":
        return "FinAIOS-macOS.dmg"
    return "FinAIOS-Linux-x64.deb"


def fetch_latest_release(force: bool = False, client_os: Optional[str] = None) -> dict:
    asset_target = _detect_asset_name(client_os)
    now = time.time()
    cached = _CACHE.get("by_asset", {}).get(asset_target) if isinstance(_CACHE.get("by_asset"), dict) else None
    if not force and cached and (now - cached["ts"] < 120):
        return cached["data"]
    default_resp = {
        "current_version": APP_VERSION,
        "latest_version": APP_VERSION,
        "update_available": False,
        "release_url": f"https://github.com/{GITHUB_REPO}/releases/latest",
        "release_notes": f"FinAIOS v{APP_VERSION} — Person-wise Udhaar Khata, instant voice & chat copilot, percentage credit meter, and ledger timestamps.",
        "published_at": None,
        "created_at": None,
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
                if _parse_ver(tag) < _parse_ver(APP_VERSION):
                    tag = APP_VERSION
                    notes_text = default_resp["release_notes"]
                    is_newer = False
                else:
                    notes_text = (payload.get("body") or "")[:2400] or default_resp["release_notes"]
                data = {
                    **default_resp,
                    "latest_version": tag,
                    "update_available": is_newer,
                    "release_url": payload.get("html_url") or default_resp["release_url"],
                    "release_notes": notes_text,
                    "published_at": payload.get("published_at"),
                    "created_at": payload.get("created_at"),
                    "download_url": dl_url,
                }
                _CACHE.setdefault("by_asset", {})[asset_target] = {"ts": now, "data": data}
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
                _CACHE.setdefault("by_asset", {})[asset_target] = {"ts": now, "data": data}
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
    published_at: Optional[str] = None
    created_at: Optional[str] = None
    asset_name: str
    download_url: Optional[str] = None
    can_auto_install: bool
    checked_offline: bool = False


class UpdateInstallResponse(BaseModel):
    started: bool
    target_version: str
    message: str
    fallback_url: Optional[str] = None
    status: str = "downloading"
    progress: int = 0


class UpdateStatusResponse(BaseModel):
    status: str
    progress: int = 0
    downloaded_bytes: int = 0
    total_bytes: int = 0
    target_version: str = APP_VERSION
    asset_name: str = ""
    message: str = ""
    error: Optional[str] = None
    download_url: Optional[str] = None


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


def _set_install_state(**patch) -> dict:
    with _INSTALL_LOCK:
        _INSTALL_STATE.update(patch)
        return dict(_INSTALL_STATE)


def get_install_status() -> dict:
    with _INSTALL_LOCK:
        return dict(_INSTALL_STATE)


def _format_mb(num_bytes: int) -> str:
    return f"{num_bytes / (1024 * 1024):.1f} MB"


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
        timeout_cfg = httpx.Timeout(connect=15.0, read=60.0, write=30.0, pool=15.0)
        downloaded = 0
        total = 0

        with httpx.Client(timeout=timeout_cfg, verify=certifi.where(), follow_redirects=True) as client:
            with client.stream("GET", download_url, headers={"User-Agent": f"FinAIOS/{APP_VERSION}"}) as stream:
                stream.raise_for_status()
                total = int(stream.headers.get("content-length") or 0)
                _set_install_state(
                    total_bytes=total,
                    message=f"Downloading {asset_name} (0.0 MB{f' / {_format_mb(total)}' if total else ''})...",
                )
                last_report = 0.0
                with part_target.open("wb") as fh:
                    for chunk in stream.iter_bytes(chunk_size=65536):
                        if not chunk:
                            continue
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
            raise RuntimeError("Downloaded update package was incomplete or corrupted.")

        part_target.replace(target)
        _set_install_state(
            status="installing",
            progress=100,
            downloaded_bytes=downloaded,
            total_bytes=total or downloaded,
            message=f"Download complete! Launching FinAIOS {ver_label} installer...",
        )

        if sys.platform.startswith("win") and asset_name.endswith(".exe"):
            bat_path = tmp_dir / "finaios_apply_update.bat"
            bat_path.write_text(
                f'@echo off\r\n'
                f'timeout /t 2 /nobreak >nul\r\n'
                f'start "" "{target}" /CLOSEAPPLICATIONS /FORCECLOSEAPPLICATIONS /NORESTART\r\n',
                encoding="utf-8",
            )
            subprocess.Popen(["cmd", "/c", str(bat_path)], creationflags=0x08000000)
            time.sleep(1.5)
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


def start_background_update(info: dict) -> dict:
    current = get_install_status()
    if current["status"] in ("downloading", "installing"):
        return {
            "started": True,
            "target_version": current.get("target_version") or info.get("latest_version", APP_VERSION),
            "message": current.get("message") or "Download already in progress...",
            "fallback_url": info.get("release_url"),
            "status": current["status"],
            "progress": current.get("progress", 0),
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
    t = threading.Thread(
        target=_run_background_installer,
        args=(info["download_url"], info["asset_name"], info["latest_version"]),
        daemon=True,
    )
    t.start()
    return {
        "started": True,
        "target_version": info["latest_version"],
        "message": f"Downloading FinAIOS v{info['latest_version']}...",
        "fallback_url": info.get("release_url"),
        "status": "downloading",
        "progress": 0,
    }


@router.get("/updates", response_model=UpdateCheckResponse)
async def check_updates(
    request: Request,
    force: bool = False,
    client_os: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    inferred_os = client_os
    if not inferred_os:
        ua = (request.headers.get("user-agent") or "").lower()
        if "windows" in ua:
            inferred_os = "windows"
        elif "macintosh" in ua or "mac os" in ua:
            inferred_os = "macos"
        elif "linux" in ua:
            inferred_os = "linux"
    return UpdateCheckResponse(**fetch_latest_release(force=force, client_os=inferred_os))


@router.get("/updates/status", response_model=UpdateStatusResponse)
async def update_download_status(current_user: User = Depends(get_current_user)):
    return UpdateStatusResponse(**get_install_status())


@router.post("/updates/install", response_model=UpdateInstallResponse)
async def install_update(
    request: Request,
    client_os: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    inferred_os = client_os
    if not inferred_os:
        ua = (request.headers.get("user-agent") or "").lower()
        if "windows" in ua:
            inferred_os = "windows"
        elif "macintosh" in ua or "mac os" in ua:
            inferred_os = "macos"
    info = fetch_latest_release(force=True, client_os=inferred_os)
    if not info["update_available"] or not info.get("download_url"):
        return UpdateInstallResponse(
            started=False,
            target_version=info["latest_version"],
            message=f"FinAIOS v{info['current_version']} is already up to date.",
            fallback_url=info.get("release_url"),
            status="idle",
            progress=0,
        )

    return UpdateInstallResponse(**start_background_update(info))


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


@router.get("/cloud-sync/export")
async def export_cloud_account_snapshot(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Exports a portable JSON workspace snapshot for the current email account
    (works on both Render PostgreSQL and local SQLite).
    """
    from sqlalchemy import select
    from app.models.category import Category
    from app.models.customer import Customer
    from app.models.vendor import Vendor
    from app.models.transaction import Transaction
    from app.models.invoice import Invoice
    from app.models.payment import Payment
    from app.models.preference import UserPreference
    from app.models.notification import Notification
    from sqlalchemy.orm import selectinload

    cats = (await session.execute(select(Category).where(Category.user_id == current_user.id))).scalars().all()
    custs = (await session.execute(select(Customer).where(Customer.user_id == current_user.id))).scalars().all()
    vends = (await session.execute(select(Vendor).where(Vendor.user_id == current_user.id))).scalars().all()
    txs = (
        await session.execute(
            select(Transaction).where(Transaction.user_id == current_user.id, Transaction.is_deleted == False)
        )
    ).scalars().all()
    invs = (
        await session.execute(
            select(Invoice).options(selectinload(Invoice.items)).where(Invoice.user_id == current_user.id)
        )
    ).scalars().all()
    pays = (await session.execute(select(Payment).where(Payment.user_id == current_user.id))).scalars().all()
    pref = (await session.execute(select(UserPreference).where(UserPreference.user_id == current_user.id))).scalars().first()
    notifs = (await session.execute(select(Notification).where(Notification.user_id == current_user.id))).scalars().all()

    snapshot = {
        "schema": "finaios.account.snapshot.v1",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "account": {
            "email": current_user.email,
            "name": current_user.name,
            "upi_id": current_user.upi_id,
            "phone": current_user.phone,
            "company_name": current_user.company_name,
            "gst_number": current_user.gst_number,
            "address": current_user.address,
            "bio": current_user.bio,
        },
        "preferences": {
            "currency": pref.currency if pref else "INR",
            "theme": pref.theme if pref else "system",
            "language": pref.language if pref else "en",
            "plan_tier": pref.plan_tier if pref else "basic",
        },
        "categories": [
            {
                "id": c.id,
                "name": c.name,
                "type": c.type,
                "icon": c.icon,
                "color": c.color,
            }
            for c in cats
        ],
        "customers": [
            {
                "id": c.id,
                "name": c.name,
                "email": c.email,
                "phone": c.phone,
                "company": c.company,
                "address": c.address,
                "tax_number": c.tax_number,
                "notes": c.notes,
                "is_archived": c.is_archived,
            }
            for c in custs
        ],
        "vendors": [
            {
                "id": v.id,
                "name": v.name,
                "email": v.email,
                "phone": v.phone,
                "company": v.company,
                "address": v.address,
                "tax_number": v.tax_number,
                "notes": v.notes,
                "is_archived": v.is_archived,
            }
            for v in vends
        ],
        "transactions": [
            {
                "id": t.id,
                "category_id": t.category_id,
                "type": t.type,
                "amount": str(t.amount),
                "currency": t.currency,
                "description": t.description,
                "transaction_date": str(t.transaction_date),
                "payment_method": t.payment_method,
                "reference": t.reference,
                "notes": t.notes,
                "source": t.source,
            }
            for t in txs
        ],
        "invoices": [
            {
                "id": i.id,
                "customer_id": i.customer_id,
                "invoice_number": i.invoice_number,
                "issue_date": str(i.issue_date),
                "due_date": str(i.due_date),
                "status": i.status,
                "currency": i.currency,
                "subtotal": str(i.subtotal),
                "tax_total": str(i.tax_total),
                "discount_total": str(i.discount_total),
                "total": str(i.total),
                "amount_paid": str(i.amount_paid),
                "balance_due": str(i.balance_due),
                "notes": i.notes,
                "items": [
                    {
                        "id": it.id,
                        "description": it.description,
                        "quantity": str(it.quantity),
                        "unit_price": str(it.unit_price),
                        "tax_rate": str(it.tax_rate),
                        "tax_amount": str(it.tax_amount),
                        "discount_amount": str(it.discount_amount),
                        "total": str(it.total),
                    }
                    for it in (i.items or [])
                ],
            }
            for i in invs
        ],
        "payments": [
            {
                "id": p.id,
                "invoice_id": p.invoice_id,
                "amount": str(p.amount),
                "payment_date": str(p.payment_date),
                "payment_method": p.payment_method,
                "reference": p.reference,
                "notes": p.notes,
                "is_reversed": p.is_reversed,
            }
            for p in pays
        ],
        "notifications_count": len(notifs),
    }
    return snapshot


@router.post("/cloud-sync/import")
async def import_cloud_account_snapshot(
    snapshot: dict,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Restores/merges a portable JSON workspace snapshot into the signed-in account
    on either Render PostgreSQL or local SQLite.
    """
    from datetime import date as date_cls
    from decimal import Decimal
    from sqlalchemy import select
    from app.models.category import Category
    from app.models.customer import Customer
    from app.models.vendor import Vendor
    from app.models.transaction import Transaction
    from app.models.invoice import Invoice
    from app.models.invoice_item import InvoiceItem
    from app.models.payment import Payment

    if not isinstance(snapshot, dict) or snapshot.get("schema") != "finaios.account.snapshot.v1":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid FinAIOS workspace snapshot format.")

    counts = {"categories": 0, "customers": 0, "vendors": 0, "transactions": 0, "invoices": 0}

    # Categories
    existing_cat_ids = {
        r[0] for r in (await session.execute(select(Category.id))).all()
    }
    for c in snapshot.get("categories") or []:
        cid = str(c.get("id") or "")
        if not cid or cid in existing_cat_ids:
            continue
        session.add(
            Category(
                id=cid,
                user_id=current_user.id,
                name=str(c.get("name") or "Category")[:100],
                type=str(c.get("type") or "expense"),
                icon=str(c.get("icon") or "folder"),
                color=str(c.get("color") or "#6366f1"),
                is_system=False,
            )
        )
        existing_cat_ids.add(cid)
        counts["categories"] += 1

    # Customers
    existing_cust_ids = {
        r[0] for r in (await session.execute(select(Customer.id).where(Customer.user_id == current_user.id))).all()
    }
    for c in snapshot.get("customers") or []:
        cid = str(c.get("id") or "")
        if not cid or cid in existing_cust_ids:
            continue
        session.add(
            Customer(
                id=cid,
                user_id=current_user.id,
                name=str(c.get("name") or "Customer")[:120],
                email=c.get("email"),
                phone=c.get("phone"),
                company=c.get("company"),
                address=c.get("address"),
                tax_number=c.get("tax_number"),
                notes=c.get("notes"),
                is_archived=bool(c.get("is_archived", False)),
            )
        )
        existing_cust_ids.add(cid)
        counts["customers"] += 1

    # Vendors
    existing_vend_ids = {
        r[0] for r in (await session.execute(select(Vendor.id).where(Vendor.user_id == current_user.id))).all()
    }
    for v in snapshot.get("vendors") or []:
        vid = str(v.get("id") or "")
        if not vid or vid in existing_vend_ids:
            continue
        session.add(
            Vendor(
                id=vid,
                user_id=current_user.id,
                name=str(v.get("name") or "Vendor")[:120],
                email=v.get("email"),
                phone=v.get("phone"),
                company=v.get("company"),
                address=v.get("address"),
                tax_number=v.get("tax_number"),
                notes=v.get("notes"),
                is_archived=bool(v.get("is_archived", False)),
            )
        )
        existing_vend_ids.add(vid)
        counts["vendors"] += 1

    # Transactions
    existing_tx_ids = {
        r[0] for r in (await session.execute(select(Transaction.id).where(Transaction.user_id == current_user.id))).all()
    }
    for t in snapshot.get("transactions") or []:
        tid = str(t.get("id") or "")
        if not tid or tid in existing_tx_ids:
            continue
        tx_date = date_cls.fromisoformat(str(t.get("transaction_date") or date_cls.today().isoformat())[:10])
        cat_id = t.get("category_id")
        if cat_id and cat_id not in existing_cat_ids:
            cat_id = None
        session.add(
            Transaction(
                id=tid,
                user_id=current_user.id,
                category_id=cat_id,
                type="income" if str(t.get("type")).lower() == "income" else "expense",
                amount=Decimal(str(t.get("amount") or "0.00")),
                currency=str(t.get("currency") or "INR").upper(),
                description=str(t.get("description") or "Imported Transaction")[:255],
                transaction_date=tx_date,
                payment_method=str(t.get("payment_method") or "bank_transfer"),
                reference=t.get("reference"),
                notes=t.get("notes"),
                source=str(t.get("source") or "cloud_sync"),
                is_deleted=False,
            )
        )
        existing_tx_ids.add(tid)
        counts["transactions"] += 1

    # Invoices & Items
    existing_inv_ids = {
        r[0] for r in (await session.execute(select(Invoice.id).where(Invoice.user_id == current_user.id))).all()
    }
    for inv in snapshot.get("invoices") or []:
        iid = str(inv.get("id") or "")
        cust_id = str(inv.get("customer_id") or "")
        if not iid or iid in existing_inv_ids or cust_id not in existing_cust_ids:
            continue
        session.add(
            Invoice(
                id=iid,
                user_id=current_user.id,
                customer_id=cust_id,
                invoice_number=str(inv.get("invoice_number") or f"INV-{iid[:6].upper()}"),
                issue_date=date_cls.fromisoformat(str(inv.get("issue_date") or date_cls.today().isoformat())[:10]),
                due_date=date_cls.fromisoformat(str(inv.get("due_date") or date_cls.today().isoformat())[:10]),
                status=str(inv.get("status") or "Draft"),
                currency=str(inv.get("currency") or "INR").upper(),
                subtotal=Decimal(str(inv.get("subtotal") or "0.00")),
                tax_total=Decimal(str(inv.get("tax_total") or "0.00")),
                discount_total=Decimal(str(inv.get("discount_total") or "0.00")),
                total=Decimal(str(inv.get("total") or "0.00")),
                amount_paid=Decimal(str(inv.get("amount_paid") or "0.00")),
                balance_due=Decimal(str(inv.get("balance_due") or "0.00")),
                notes=inv.get("notes"),
            )
        )
        for it in inv.get("items") or []:
            session.add(
                InvoiceItem(
                    id=str(it.get("id") or f"{iid}-{len(existing_inv_ids)}"),
                    invoice_id=iid,
                    description=str(it.get("description") or "Item"),
                    quantity=Decimal(str(it.get("quantity") or "1")),
                    unit_price=Decimal(str(it.get("unit_price") or "0.00")),
                    tax_rate=Decimal(str(it.get("tax_rate") or "0.00")),
                    tax_amount=Decimal(str(it.get("tax_amount") or "0.00")),
                    discount_amount=Decimal(str(it.get("discount_amount") or "0.00")),
                    total=Decimal(str(it.get("total") or "0.00")),
                )
            )
        existing_inv_ids.add(iid)
        counts["invoices"] += 1

    # Payments
    existing_pay_ids = {
        r[0] for r in (await session.execute(select(Payment.id).where(Payment.user_id == current_user.id))).all()
    }
    for p in snapshot.get("payments") or []:
        pid = str(p.get("id") or "")
        inv_id = str(p.get("invoice_id") or "")
        if not pid or pid in existing_pay_ids or inv_id not in existing_inv_ids:
            continue
        session.add(
            Payment(
                id=pid,
                user_id=current_user.id,
                invoice_id=inv_id,
                amount=Decimal(str(p.get("amount") or "0.00")),
                payment_date=date_cls.fromisoformat(str(p.get("payment_date") or date_cls.today().isoformat())[:10]),
                payment_method=str(p.get("payment_method") or "bank_transfer"),
                reference=p.get("reference"),
                notes=p.get("notes"),
                is_reversed=bool(p.get("is_reversed", False)),
            )
        )

    await session.commit()
    return {
        "restored": True,
        "imported": counts,
        "message": f"Cloud workspace synced ({counts['transactions']} tx, {counts['invoices']} invoices imported).",
    }


class StatementBackupEmailRequest(BaseModel):
    to_email: Optional[str] = None


@router.post("/statement/email-backup")
async def email_statement_backup(
    payload: StatementBackupEmailRequest = StatementBackupEmailRequest(),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Generate a date-sorted CSV statement and full JSON backup vault, then email
    both attachments to the user's Gmail/account address (used for 29-day auto-backup).
    """
    import csv
    import io
    from app.services.email_service import is_smtp_configured, send_statement_backup_email

    target_email = (payload.to_email or current_user.email or "").strip()
    if not target_email or "@" not in target_email:
        raise HTTPException(status_code=400, detail="Valid Gmail/email address is required.")

    snapshot = await export_cloud_snapshot(current_user=current_user, session=session)
    txs = sorted(
        snapshot.get("transactions") or [],
        key=lambda t: str(t.get("transaction_date") or ""),
    )

    total_in = sum(float(t.get("amount") or 0) for t in txs if t.get("type") == "income")
    total_out = sum(float(t.get("amount") or 0) for t in txs if t.get("type") != "income")
    net = total_in - total_out
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Type", "Description", "Payment Method", "Reference", "Amount", "Running Balance"])
    running = 0.0
    for t in txs:
        amt = float(t.get("amount") or 0)
        running += amt if t.get("type") == "income" else -amt
        writer.writerow([
            t.get("transaction_date") or "",
            "Credit" if t.get("type") == "income" else "Debit",
            t.get("description") or "",
            t.get("payment_method") or "",
            t.get("reference") or "",
            f"{amt:.2f}",
            f"{running:.2f}",
        ])

    csv_bytes = buf.getvalue().encode("utf-8-sig")
    json_bytes = json.dumps(snapshot, indent=2, default=str).encode("utf-8")

    sent = await send_statement_backup_email(
        to_email=target_email,
        user_name=current_user.name or target_email,
        date_label=today_str,
        tx_count=len(txs),
        net_balance_str=f"{net:,.2f}",
        csv_filename=f"FinAIOS-Statement-{today_str}.csv",
        csv_bytes=csv_bytes,
        json_filename=f"FinAIOS-Vault-Backup-{today_str}.json",
        json_bytes=json_bytes,
    )

    return {
        "sent": sent,
        "smtp_configured": is_smtp_configured(),
        "to_email": target_email,
        "transactions_count": len(txs),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "message": (
            f"Date-sorted statement & vault backup emailed to {target_email}."
            if sent
            else f"Vault backup prepared ({len(txs)} transactions). Configure SMTP on Render to auto-deliver to {target_email}."
        ),
    }
