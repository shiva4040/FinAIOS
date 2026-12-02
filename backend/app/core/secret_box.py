import base64
import hashlib
import hmac
import os
from typing import Optional

from app.core.config import settings


def _derive_keys() -> tuple[bytes, bytes]:
    master = settings.JWT_SECRET_KEY.encode("utf-8")
    enc_key = hashlib.sha256(b"finaios-enc:" + master).digest()
    mac_key = hashlib.sha256(b"finaios-mac:" + master).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: str) -> str:
    """Encrypts a sensitive API key with a random nonce + HMAC-SHA256 integrity tag."""
    if not plaintext:
        return ""
    enc_key, mac_key = _derive_keys()
    raw = plaintext.encode("utf-8")
    nonce = os.urandom(16)
    stream = _keystream(enc_key, nonce, len(raw))
    ciphertext = bytes(a ^ b for a, b in zip(raw, stream))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    token = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"v1:{token}"


def decrypt_secret(stored: Optional[str]) -> Optional[str]:
    """Decrypts and verifies an API key created by encrypt_secret."""
    if not stored or not stored.startswith("v1:"):
        return None
    try:
        blob = base64.urlsafe_b64decode(stored[3:].encode("ascii"))
        if len(blob) < 48:
            return None
        nonce, tag, ciphertext = blob[:16], blob[16:48], blob[48:]
        enc_key, mac_key = _derive_keys()
        expected_tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
        if not hmac.compare_digest(tag, expected_tag):
            return None
        stream = _keystream(enc_key, nonce, len(ciphertext))
        plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream))
        return plaintext.decode("utf-8")
    except Exception:
        return None


def mask_secret(raw: Optional[str]) -> Optional[str]:
    """Returns a non-sensitive masked preview such as 'AIza••••7xQp'."""
    if not raw:
        return None
    s = raw.strip()
    if len(s) <= 8:
        return "•" * len(s)
    return f"{s[:4]}{'•' * 6}{s[-4:]}"


def is_placeholder_key(value: Optional[str]) -> bool:
    if not value:
        return True
    v = value.strip().lower()
    return (
        not v
        or v.startswith("your_")
        or v in {"changeme", "none", "null", "placeholder", "demo"}
    )
