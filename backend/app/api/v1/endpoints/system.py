import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Optional
import certifi
import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.dependencies import get_current_user
from app.core.version import APP_VERSION, GITHUB_REPO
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
