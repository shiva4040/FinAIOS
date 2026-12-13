import base64
import json
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, Optional
from collections import defaultdict
import secrets
import time

import certifi
import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    BadRequestException,
    ConflictException,
    UnauthorizedException,
    NotFoundException,
)
from app.core.security import (
    hash_password,
    verify_password,
    validate_password_strength,
    create_access_token,
    generate_secure_token,
    hash_token,
)
from app.repositories.user_repo import UserRepository
from app.models.user import User


# In-memory sliding window rate limiter for login attempts
_login_attempts: Dict[str, list] = defaultdict(list)


def check_rate_limit(ip_or_email: str, max_attempts: Optional[int] = None) -> None:
    now = time.time()
    window = 60.0  # 1 minute
    limit = max_attempts if max_attempts is not None else settings.LOGIN_RATE_LIMIT_PER_MINUTE
    attempts = [t for t in _login_attempts[ip_or_email] if now - t < window]
    _login_attempts[ip_or_email] = attempts
    if len(attempts) >= limit:
        raise BadRequestException("Too many login attempts. Please wait 1 minute before trying again.")
    _login_attempts[ip_or_email].append(now)


_GOOGLE_HTTP_CLIENT: Optional[httpx.AsyncClient] = None


def _get_google_http_client() -> httpx.AsyncClient:
    global _GOOGLE_HTTP_CLIENT
    if _GOOGLE_HTTP_CLIENT is None or _GOOGLE_HTTP_CLIENT.is_closed:
        _GOOGLE_HTTP_CLIENT = httpx.AsyncClient(
            timeout=10.0,
            verify=certifi.where(),
            limits=httpx.Limits(max_keepalive_connections=25, max_connections=60),
        )
    return _GOOGLE_HTTP_CLIENT


def _decode_unverified_jwt_payload(jwt_token: str) -> Dict[str, Any]:
    """Decode JWT payload from a token already received directly over TLS from Google's token endpoint."""
    parts = str(jwt_token or "").split(".")
    if len(parts) < 2:
        return {}
    padded = parts[1] + "=" * (-len(parts[1]) % 4)
    return json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))


class AuthService:
    def __init__(self, session: AsyncSession):
        self.session = session
        self.user_repo = UserRepository(session)

    async def register(
        self,
        name: str,
        email: str,
        password: str,
        client_id: str = "reg_default",
        ip_address: Optional[str] = None,
    ) -> Dict[str, Any]:
        check_rate_limit(client_id)
        validate_password_strength(password)
        normalized_email = email.strip().lower()

        existing = await self.user_repo.get_by_email(normalized_email)
        if existing:
            raise ConflictException("An account with this email address already exists")

        pwd_hash = hash_password(password)
        user = await self.user_repo.create(
            name=name,
            email=normalized_email,
            password_hash=pwd_hash,
            auth_provider="email",
            last_login_at=datetime.now(timezone.utc),
            last_login_ip=ip_address,
        )
        await self.session.commit()
        await self.session.refresh(user)

        tokens = await self._issue_tokens(user)
        return {
            "user": user,
            "tokens": tokens
        }

    async def login(
        self,
        email: str,
        password: str,
        client_id: str = "default",
        ip_address: Optional[str] = None,
    ) -> Dict[str, Any]:
        check_rate_limit(client_id)
        normalized_email = email.strip().lower()
        user = await self.user_repo.get_by_email(normalized_email)

        if not user or not verify_password(password, user.password_hash):
            raise UnauthorizedException("Invalid email or password")

        if not user.is_active:
            raise UnauthorizedException("Account is currently deactivated")

        user.last_login_at = datetime.now(timezone.utc)
        if ip_address:
            user.last_login_ip = ip_address
        tokens = await self._issue_tokens(user)
        await self.session.commit()
        await self.session.refresh(user)
        return {
            "user": user,
            "tokens": tokens
        }

    async def google_login(
        self,
        id_token: Optional[str] = None,
        access_token: Optional[str] = None,
        client_id: str = "google_default",
        ip_address: Optional[str] = None,
        from_oauth_exchange: bool = False,
    ) -> Dict[str, Any]:
        check_rate_limit(client_id)
        if not id_token and not access_token:
            raise BadRequestException("Google credential (id_token or access_token) is required")

        profile: Dict[str, Any] = {}
        try:
            if id_token and from_oauth_exchange:
                # id_token came directly from Google's oauth2/token endpoint over TLS: verify claims locally (0 extra network RTT)
                profile = _decode_unverified_jwt_payload(id_token)
                expected_cid = (settings.GOOGLE_CLIENT_ID or "").strip()
                if expected_cid and profile.get("aud") not in {expected_cid, profile.get("azp")}:
                    raise UnauthorizedException("Google token audience mismatch")
            else:
                http_client = _get_google_http_client()
                if id_token:
                    resp = await http_client.get(
                        "https://oauth2.googleapis.com/tokeninfo",
                        params={"id_token": id_token},
                    )
                    if resp.status_code != 200:
                        raise UnauthorizedException("Invalid or expired Google ID token")
                    profile = resp.json()
                    expected_cid = (settings.GOOGLE_CLIENT_ID or "").strip()
                    if expected_cid and profile.get("aud") not in {expected_cid, profile.get("azp")}:
                        raise UnauthorizedException("Google token audience mismatch")
                else:
                    resp = await http_client.get(
                        "https://www.googleapis.com/oauth2/v3/userinfo",
                        headers={"Authorization": f"Bearer {access_token}"},
                    )
                    if resp.status_code != 200:
                        raise UnauthorizedException("Invalid or expired Google access token")
                    profile = resp.json()
        except UnauthorizedException:
            raise
        except Exception as exc:
            raise BadRequestException(f"Unable to verify Google account: {str(exc)[:140]}")

        email = str(profile.get("email") or "").strip().lower()
        email_verified = str(profile.get("email_verified", "true")).lower() in {"true", "1"}
        if not email or not email_verified:
            raise UnauthorizedException("Google account does not have a verified email address")

        display_name = str(profile.get("name") or email.split("@")[0]).strip()[:100]
        picture = str(profile.get("picture") or "").strip() or None
        now = datetime.now(timezone.utc)

        user = await self.user_repo.get_by_email(email)
        if not user:
            random_secret = generate_secure_token()
            user = await self.user_repo.create(
                name=display_name,
                email=email,
                password_hash=hash_password(random_secret),
                avatar_url=picture,
                is_verified=True,
                auth_provider="google",
                last_login_at=now,
                last_login_ip=ip_address,
            )
        else:
            if not user.is_active:
                raise UnauthorizedException("Account is currently deactivated")
            user.is_verified = True
            user.auth_provider = "google"
            if picture and not user.avatar_url:
                user.avatar_url = picture
            user.last_login_at = now
            if ip_address:
                user.last_login_ip = ip_address

        await self.session.flush()
        tokens = await self._issue_tokens(user)
        await self.session.commit()
        return {"user": user, "tokens": tokens}

    async def refresh_token(self, raw_refresh_token: str) -> Dict[str, Any]:
        if not raw_refresh_token:
            raise UnauthorizedException("Refresh token is required")

        t_hash = hash_token(raw_refresh_token)
        token_record = await self.user_repo.get_refresh_token(t_hash)

        if not token_record:
            raise UnauthorizedException("Invalid refresh token")

        if token_record.is_revoked:
            # Possible token reuse attack detected! Revoke all tokens for safety
            await self.user_repo.revoke_all_user_tokens(token_record.user_id)
            await self.session.commit()
            raise UnauthorizedException("Revoked refresh token presented. All sessions terminated.")

        now = datetime.now(timezone.utc)
        # Ensure timezone-aware comparison
        exp = token_record.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)

        if exp < now:
            token_record.is_revoked = True
            await self.session.commit()
            raise UnauthorizedException("Refresh token has expired")

        user = await self.user_repo.get_by_id(token_record.user_id)
        if not user or not user.is_active:
            raise UnauthorizedException("User account not found or inactive")

        # ROTATION: Revoke old token and issue new refresh token
        new_raw_refresh = generate_secure_token()
        new_t_hash = hash_token(new_raw_refresh)
        new_expires_at = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

        await self.user_repo.revoke_refresh_token(token_record, replaced_by=new_t_hash)
        await self.user_repo.create_refresh_token(user.id, new_t_hash, new_expires_at)

        new_access_token = create_access_token({"sub": user.id, "email": user.email})
        await self.session.commit()

        return {
            "access_token": new_access_token,
            "refresh_token": new_raw_refresh,
            "token_type": "bearer",
            "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60
        }

    async def logout(self, raw_refresh_token: Optional[str]) -> None:
        if raw_refresh_token:
            t_hash = hash_token(raw_refresh_token)
            token_record = await self.user_repo.get_refresh_token(t_hash)
            if token_record and not token_record.is_revoked:
                await self.user_repo.revoke_refresh_token(token_record)
                await self.session.commit()

    async def change_password(self, user: User, current_password: str, new_password: str) -> None:
        if not verify_password(current_password, user.password_hash):
            raise BadRequestException("Current password is incorrect")

        validate_password_strength(new_password)
        new_hash = hash_password(new_password)
        user.password_hash = new_hash
        # Revoke existing sessions on password change
        await self.user_repo.revoke_all_user_tokens(user.id)
        await self.session.commit()

    async def forgot_password(self, email: str, client_id: str = "forgot_default") -> Optional[str]:
        """
        Generates a reset token if user exists.
        Always returns generic response to prevent user enumeration.
        """
        check_rate_limit(client_id)
        normalized = email.strip().lower()
        user = await self.user_repo.get_by_email(normalized)
        if not user:
            return None

        raw_token = f"{secrets.randbelow(900000) + 100000}"
        t_hash = hash_token(raw_token)
        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES)

        await self.user_repo.create_password_reset_token(user.id, t_hash, expires_at)
        await self.session.commit()
        return raw_token

    async def verify_reset_otp(
        self,
        raw_token: str,
        email: Optional[str] = None,
        client_id: str = "verify_otp_default",
    ) -> None:
        check_rate_limit(client_id)
        cleaned = (raw_token or "").strip()
        if not cleaned:
            raise BadRequestException("OTP is required")

        t_hash = hash_token(cleaned)
        reset_record = await self.user_repo.get_password_reset_token(t_hash)
        if not reset_record or reset_record.is_used:
            raise BadRequestException("Invalid or already used OTP")

        now = datetime.now(timezone.utc)
        exp = reset_record.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < now:
            raise BadRequestException("OTP has expired")

        if email:
            user = await self.user_repo.get_by_id(reset_record.user_id)
            if not user or user.email.strip().lower() != email.strip().lower():
                raise BadRequestException("Invalid OTP for this email")

    async def reset_password(
        self,
        raw_token: str,
        new_password: str,
        client_id: str = "reset_default",
    ) -> None:
        check_rate_limit(client_id)
        if not raw_token:
            raise BadRequestException("Reset token is required")

        validate_password_strength(new_password)
        t_hash = hash_token(raw_token)
        reset_record = await self.user_repo.get_password_reset_token(t_hash)

        if not reset_record or reset_record.is_used:
            raise BadRequestException("Invalid or already used password reset token")

        now = datetime.now(timezone.utc)
        exp = reset_record.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)

        if exp < now:
            raise BadRequestException("Password reset token has expired")

        user = await self.user_repo.get_by_id(reset_record.user_id)
        if not user:
            raise NotFoundException("User not found")

        user.password_hash = hash_password(new_password)
        await self.user_repo.mark_password_reset_used(reset_record)
        await self.user_repo.revoke_all_user_tokens(user.id)
        await self.session.commit()

    async def _issue_tokens(self, user: User) -> Dict[str, Any]:
        access_token = create_access_token({"sub": user.id, "email": user.email})
        raw_refresh = generate_secure_token()
        t_hash = hash_token(raw_refresh)
        expires_at = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

        await self.user_repo.create_refresh_token(user.id, t_hash, expires_at)
        return {
            "access_token": access_token,
            "refresh_token": raw_refresh,
            "token_type": "bearer",
            "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60
        }
