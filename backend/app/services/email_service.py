import asyncio
import logging
import smtplib
from email.message import EmailMessage
from app.core.config import settings

logger = logging.getLogger(__name__)


def is_smtp_configured() -> bool:
    return bool(
        (settings.SMTP_HOST or "").strip()
        and (settings.SMTP_USER or "").strip()
        and (settings.SMTP_PASSWORD or "").strip()
    )


def _send_smtp_sync(to_email: str, subject: str, text_body: str, html_body: str) -> None:
    host = (settings.SMTP_HOST or "").strip()
    port = int(settings.SMTP_PORT or 587)
    user = (settings.SMTP_USER or "").strip()
    password = (settings.SMTP_PASSWORD or "").strip()
    sender = (settings.SMTP_FROM or user).strip()

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"FinAIOS <{sender}>" if "<" not in sender else sender
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=15) as server:
            server.login(user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.starttls()
            server.login(user, password)
            server.send_message(msg)


async def send_password_reset_otp_email(to_email: str, otp_code: str, expires_minutes: int) -> bool:
    """
    Sends a 6-digit password reset OTP email via SMTP if configured.
    Returns True if delivered, False if SMTP is not configured or fails.
    """
    if not is_smtp_configured():
        logger.warning("SMTP not configured; password reset OTP generated for %s but email not sent.", to_email)
        return False

    subject = "FinAIOS Password Reset OTP"
    text_body = (
        f"Your FinAIOS password reset OTP is: {otp_code}\n\n"
        f"This code expires in {expires_minutes} minutes.\n"
        "If you did not request a password reset, you can safely ignore this email."
    )
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0f172a; color: #e2e8f0; border-radius: 16px;">
      <h2 style="margin: 0 0 12px; color: #ffffff; font-size: 20px;">FinAIOS Password Reset</h2>
      <p style="margin: 0 0 20px; color: #94a3b8; font-size: 14px; line-height: 1.5;">
        Use the 6-digit verification code below to reset your FinAIOS password. It expires in {expires_minutes} minutes.
      </p>
      <div style="background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; text-align: center; letter-spacing: 6px; font-size: 28px; font-weight: 700; color: #818cf8; font-family: monospace;">
        {otp_code}
      </div>
      <p style="margin: 20px 0 0; color: #64748b; font-size: 12px;">
        If you didn't request this, you can safely ignore this email.
      </p>
    </div>
    """
    try:
        await asyncio.to_thread(_send_smtp_sync, to_email, subject, text_body, html_body)
        return True
    except Exception as exc:
        logger.error("Failed to send OTP email to %s: %s", to_email, exc)
        return False
