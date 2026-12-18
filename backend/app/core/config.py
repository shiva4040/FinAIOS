from typing import List, Optional
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

    # Application
    APP_NAME: str = "FinAIOS"
    APP_ENV: str = "development"
    DEBUG: bool = True
    LOG_LEVEL: str = "INFO"
    API_V1_STR: str = "/api/v1"
    FRONTEND_URL: str = "http://localhost:5173"

    # Database
    DATABASE_URL: str = "sqlite+aiosqlite:///./finai.db"
    DATABASE_SYNC_URL: Optional[str] = "sqlite:///./finai.db"

    # Security & JWT
    JWT_SECRET_KEY: str = "finai_default_development_secret_key_needs_32_characters_at_least"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 5256000
    REFRESH_TOKEN_EXPIRE_DAYS: int = 3650
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 60

    # Rate Limiting
    LOGIN_RATE_LIMIT_PER_MINUTE: int = 5

    # AI Assistant (OpenAI or Gemini)
    OPENAI_API_KEY: Optional[str] = None
    OPENAI_MODEL: str = "gpt-4o-mini"
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_MODEL: str = "gemini-2.5-flash-lite"
    FREE_TRIAL_TOKENS: int = 1000
    PRO_TRIAL_TOKENS: int = 10000
    GOLD_TRIAL_TOKENS: int = 50000

    # OAuth & Developer Admin
    GOOGLE_CLIENT_ID: Optional[str] = None
    GOOGLE_CLIENT_SECRET: Optional[str] = None
    ADMIN_EMAILS: str = "shiva19503@gmail.com"
    ADMIN_SECRET_KEY: Optional[str] = None

    # Optional SMTP Email Delivery (for Forgot Password OTP)
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM: Optional[str] = None

    # Merchant Payment & Billing Integration (UPI / QR / Razorpay)
    MERCHANT_UPI_ID: str = "finaios@upi"
    MERCHANT_PAYEE_NAME: str = "FinAIOS"
    MERCHANT_SUPPORT_EMAIL: str = "billing@finaios.in"
    RAZORPAY_KEY_ID: Optional[str] = None
    RAZORPAY_KEY_SECRET: Optional[str] = None

    # CORS
    BACKEND_CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "https://appassets.androidplatform.net",
        "capacitor://localhost",
    ]

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def normalize_async_db_url(cls, v):
        if isinstance(v, str):
            val = v.strip()
            if val.startswith("postgres://"):
                val = "postgresql+asyncpg://" + val[len("postgres://"):]
            elif val.startswith("postgresql://"):
                val = "postgresql+asyncpg://" + val[len("postgresql://"):]
            # asyncpg rejects psycopg-style ?sslmode=... and ?channel_binding=... query parameters
            if "postgresql+asyncpg://" in val and ("sslmode=" in val or "channel_binding=" in val):
                from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
                parsed = urlparse(val)
                q = [
                    (k, qv)
                    for k, qv in parse_qsl(parsed.query, keep_blank_values=True)
                    if k.lower() not in {"sslmode", "channel_binding"}
                ]
                ssl_vals = [qv.lower() for k, qv in parse_qsl(parsed.query, keep_blank_values=True) if k.lower() == "sslmode"]
                if ssl_vals and ssl_vals[-1] in {"require", "verify-ca", "verify-full"} and not any(k.lower() == "ssl" for k, _ in q):
                    q.append(("ssl", "require"))
                val = urlunparse(parsed._replace(query=urlencode(q)))
            return val
        return v

    @field_validator("DATABASE_SYNC_URL", mode="before")
    @classmethod
    def normalize_sync_db_url(cls, v):
        if isinstance(v, str):
            val = v.strip()
            if val.startswith("postgres://"):
                return "postgresql+psycopg://" + val[len("postgres://"):]
            if val.startswith("postgresql://"):
                return "postgresql+psycopg://" + val[len("postgresql://"):]
            if val.startswith("postgresql+asyncpg://"):
                return "postgresql+psycopg://" + val[len("postgresql+asyncpg://"):]
            return val
        return v

    @field_validator("GEMINI_MODEL", mode="before")
    @classmethod
    def normalize_gemini_model(cls, v):
        val = (v or "").strip()
        if not val or val.lower() in {"gemini-3.5-flash-lite", "gemini-lite", "gemini lite", "flash-lite"}:
            return "gemini-2.5-flash-lite"
        return val

    @field_validator("DEBUG", mode="before")
    @classmethod
    def assemble_debug(cls, v):
        if isinstance(v, str):
            return v.lower() in ("true", "1", "yes", "development", "dev")
        return bool(v)

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v):
        if isinstance(v, str):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, (list, tuple)):
            return list(v)
        return v


settings = Settings()
