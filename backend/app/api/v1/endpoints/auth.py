from typing import Any, Dict, Optional
from urllib.parse import urlencode
import certifi
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.schemas.auth import (
    RegisterRequest,
    LoginRequest,
    TokenResponse,
    RefreshTokenRequest,
    LogoutRequest,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    VerifyResetOtpRequest,
    ResetPasswordRequest,
    GoogleAuthRequest,
    GenericMessageResponse,
)
from app.schemas.user import UserResponse
from app.core.config import settings
from app.services.auth_service import AuthService, _get_google_http_client
from app.services.email_service import send_password_reset_otp_email
from app.core.dependencies import get_current_user
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
async def register(
    req: RegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_db)
):
    """Register a new user account with secure Argon2 password hashing."""
    client_ip = request.client.host if request.client else "unknown"
    service = AuthService(session)
    result = await service.register(
        name=req.name,
        email=req.email,
        password=req.password,
        client_id=f"reg_{client_ip}_{req.email.strip().lower()}",
        ip_address=client_ip,
    )
    user = result["user"]
    tokens = result["tokens"]
    return {
        "success": True,
        "user": UserResponse.model_validate(user),
        "tokens": TokenResponse(**tokens)
    }


@router.post("/login", response_model=Dict[str, Any])
async def login(
    req: LoginRequest,
    request: Request,
    session: AsyncSession = Depends(get_db)
):
    """Authenticate a user and return access & refresh tokens."""
    client_ip = request.client.host if request.client else "unknown"
    client_id = f"{client_ip}_{req.email}"

    service = AuthService(session)
    result = await service.login(
        email=req.email,
        password=req.password,
        client_id=client_id,
        ip_address=client_ip,
    )
    user = result["user"]
    tokens = result["tokens"]
    return {
        "success": True,
        "user": UserResponse.model_validate(user),
        "tokens": TokenResponse(**tokens)
    }


@router.get("/providers")
async def get_auth_providers():
    """Returns configured third-party OAuth capabilities (Google Sign-In)."""
    cid = (settings.GOOGLE_CLIENT_ID or "").strip() or None
    csec = (settings.GOOGLE_CLIENT_SECRET or "").strip() or None
    return {
        "google_enabled": bool(cid),
        "google_client_id": cid,
        "google_oauth_redirect_enabled": bool(cid and csec),
    }


@router.post("/google", response_model=Dict[str, Any])
async def google_auth_login(
    req: GoogleAuthRequest,
    request: Request,
    session: AsyncSession = Depends(get_db),
):
    """Sign in or auto-provision a FinAIOS workspace using a verified Google Account token."""
    client_ip = request.client.host if request.client else "unknown"
    service = AuthService(session)
    result = await service.google_login(
        id_token=req.id_token,
        access_token=req.access_token,
        client_id=f"google_{client_ip}",
        ip_address=client_ip,
    )
    return {
        "success": True,
        "user": UserResponse.model_validate(result["user"]),
        "tokens": TokenResponse(**result["tokens"]),
    }


def _google_callback_url(request: Request) -> str:
    url = str(request.url_for("google_oauth_callback"))
    fwd_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    if (fwd_proto == "https" or ("localhost" not in url and "127.0.0.1" not in url)) and url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    return url


def _render_app_handoff_page(deep_url: str, success: bool = True, error_msg: str = "") -> HTMLResponse:
    import html, json as _json
    safe_href = html.escape(deep_url, quote=True)
    js_url = _json.dumps(deep_url)
    title = "Signed in with Google" if success else "Google Sign-In Issue"
    subtitle = (
        "Your FinAIOS desktop session is active. Returning you to FinAIOS now..."
        if success
        else html.escape(error_msg or "Authentication did not complete.")
    )
    badge_color = "#10b981" if success else "#f43f5e"
    icon_char = "✓" if success else "!"
    body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title} — FinAIOS</title>
  <style>
    body {{ margin:0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:#0b1120; color:#f1f5f9; display:flex; align-items:center; justify-content:center; min-height:100vh; }}
    .card {{ background:rgba(15,23,42,.92); border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:32px; max-width:420px; width:90%; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,.45); }}
    .badge {{ width:54px; height:54px; border-radius:16px; background:{badge_color}22; color:{badge_color}; font-size:26px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; margin-bottom:16px; border:1px solid {badge_color}55; }}
    h1 {{ margin:0 0 8px; font-size:20px; }}
    p {{ margin:0 0 22px; font-size:13px; color:#94a3b8; line-height:1.5; }}
    a.btn {{ display:inline-block; background:#4f46e5; color:#fff; text-decoration:none; padding:11px 22px; border-radius:12px; font-weight:600; font-size:13px; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">{icon_char}</div>
    <h1>{title}</h1>
    <p id="status">{subtitle}</p>
    <a class="btn" href="{safe_href}">Open FinAIOS</a>
  </div>
  <script>
    (function () {{
      var target = {js_url};
      try {{ window.location.href = target; }} catch (e) {{}}
      setTimeout(function () {{
        try {{ window.open('', '_self'); }} catch (e) {{}}
        try {{ window.close(); }} catch (e) {{}}
      }}, 450);
      setTimeout(function () {{
        var el = document.getElementById('status');
        if (el) el.textContent = {('"Login complete! Closing this tab..."' if success else '"You can close this tab and try again in FinAIOS."')};
        try {{ window.open('', '_self'); }} catch (e) {{}}
        try {{ window.close(); }} catch (e) {{}}
      }}, 1100);
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(content=body)


def _oauth_return(login_url: str, frag: str = "", error_code: str = ""):
    if error_code:
        sep = "&" if "?" in login_url else "?"
        target = f"{login_url}{sep}google_error={error_code}"
        if login_url.startswith("finaios://"):
            return _render_app_handoff_page(target, success=False, error_msg=f"Google sign-in returned: {error_code}")
        return RedirectResponse(url=target)
    target = f"{login_url}#{frag}"
    if login_url.startswith("finaios://"):
        return _render_app_handoff_page(target, success=True)
    return RedirectResponse(url=target)


@router.get("/google/login")
async def google_oauth_redirect_start(request: Request, redirect_to: Optional[str] = Query(None)):
    """Redirect browser directly to Google Accounts OAuth consent screen."""
    cid = (settings.GOOGLE_CLIENT_ID or "").strip()
    if not cid or not (settings.GOOGLE_CLIENT_SECRET or "").strip():
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Google OAuth redirect requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET environment variables.",
        )
    callback_url = _google_callback_url(request)
    params = {
        "client_id": cid,
        "redirect_uri": callback_url,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
        "state": (redirect_to or settings.FRONTEND_URL or "https://finaios.vercel.app").strip(),
    }
    return RedirectResponse(url=f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}")


@router.get("/google/callback", name="google_oauth_callback")
async def google_oauth_callback(
    request: Request,
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_db),
):
    raw_target = (state or settings.FRONTEND_URL or "https://finaios.vercel.app").strip()
    if raw_target.startswith("finaios://"):
        login_url = raw_target
    else:
        target_base = raw_target.rstrip("/")
        login_url = target_base if target_base.endswith("/login") else f"{target_base}/login"
    if error or not code:
        return _oauth_return(login_url, error_code=error or "cancelled")

    cid = (settings.GOOGLE_CLIENT_ID or "").strip()
    csec = (settings.GOOGLE_CLIENT_SECRET or "").strip()
    callback_url = _google_callback_url(request)

    try:
        http_client = _get_google_http_client()
        tok_resp = await http_client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": cid,
                "client_secret": csec,
                "redirect_uri": callback_url,
                "grant_type": "authorization_code",
            },
        )
        tok_data = tok_resp.json()
        if tok_resp.status_code != 200 or (not tok_data.get("id_token") and not tok_data.get("access_token")):
            return _oauth_return(login_url, error_code="token_exchange_failed")

        client_ip = request.client.host if request.client else "unknown"
        service = AuthService(session)
        result = await service.google_login(
            id_token=tok_data.get("id_token"),
            access_token=tok_data.get("access_token"),
            client_id=f"google_{client_ip}",
            ip_address=client_ip,
            from_oauth_exchange=bool(tok_data.get("id_token")),
        )
        tokens = result["tokens"]
        frag = urlencode(
            {
                "google_access_token": tokens["access_token"],
                "google_refresh_token": tokens["refresh_token"],
            }
        )
        return _oauth_return(login_url, frag=frag)
    except Exception:
        return _oauth_return(login_url, error_code="oauth_failed")


@router.post("/refresh", response_model=TokenResponse)
async def refresh_token(
    req: RefreshTokenRequest,
    session: AsyncSession = Depends(get_db)
):
    """Rotate an active refresh token and issue a new access token."""
    service = AuthService(session)
    tokens = await service.refresh_token(req.refresh_token)
    return TokenResponse(**tokens)


@router.post("/logout", response_model=GenericMessageResponse)
async def logout(
    req: LogoutRequest,
    session: AsyncSession = Depends(get_db)
):
    """Revoke refresh token session."""
    service = AuthService(session)
    await service.logout(req.refresh_token)
    return GenericMessageResponse(message="Successfully logged out")


@router.get("/me", response_model=UserResponse)
async def get_current_authenticated_user(
    current_user: User = Depends(get_current_user)
):
    """Get profile of current authenticated user."""
    return UserResponse.model_validate(current_user)


@router.post("/change-password", response_model=GenericMessageResponse)
async def change_password(
    req: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """Change current user password and invalidate previous sessions."""
    service = AuthService(session)
    await service.change_password(
        user=current_user,
        current_password=req.current_password,
        new_password=req.new_password
    )
    return GenericMessageResponse(message="Password changed successfully")


@router.post("/forgot-password", response_model=GenericMessageResponse)
async def forgot_password(
    req: ForgotPasswordRequest,
    request: Request,
    session: AsyncSession = Depends(get_db)
):
    """
    Generate a 6-digit password reset OTP and email it to the user when SMTP is configured.
    Returns generic response to prevent email enumeration.
    """
    client_ip = request.client.host if request.client else "unknown"
    service = AuthService(session)
    otp = await service.forgot_password(req.email, client_id=f"forgot_{client_ip}")
    if otp:
        await send_password_reset_otp_email(
            req.email,
            otp,
            settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
        )
    return GenericMessageResponse(
        message="If an account exists with this email, a 6-digit OTP has been sent to your email."
    )


@router.post("/verify-reset-otp", response_model=GenericMessageResponse)
async def verify_reset_otp(
    req: VerifyResetOtpRequest,
    request: Request,
    session: AsyncSession = Depends(get_db),
):
    """Verify a password reset OTP before allowing password update."""
    client_ip = request.client.host if request.client else "unknown"
    service = AuthService(session)
    await service.verify_reset_otp(
        raw_token=req.otp,
        email=req.email,
        client_id=f"verify_otp_{client_ip}",
    )
    return GenericMessageResponse(message="OTP verified. Please enter your new password.")


@router.post("/reset-password", response_model=GenericMessageResponse)
async def reset_password(
    req: ResetPasswordRequest,
    request: Request,
    session: AsyncSession = Depends(get_db)
):
    """Reset password using a valid, unexpired reset token."""
    client_ip = request.client.host if request.client else "unknown"
    service = AuthService(session)
    await service.reset_password(
        raw_token=req.token,
        new_password=req.new_password,
        client_id=f"reset_{client_ip}",
    )
    return GenericMessageResponse(message="Password reset successfully. You may now login.")
