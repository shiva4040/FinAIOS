import uuid
from datetime import datetime, timezone
from sqlalchemy import String, DateTime, ForeignKey, Text, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.base import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)
    date_format: Mapped[str] = mapped_column(String(20), default="YYYY-MM-DD", nullable=False)
    language: Mapped[str] = mapped_column(String(10), default="en", nullable=False)
    theme: Mapped[str] = mapped_column(String(10), default="light", nullable=False)
    notification_preferences: Mapped[str] = mapped_column(Text, default='{"email": true, "push": true, "invoice_reminders": true}', nullable=False)
    ai_provider: Mapped[str] = mapped_column(String(20), default="auto", nullable=False)
    ai_model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    ai_api_key_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_free_tokens_used: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ai_free_tokens_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    plan_tier: Mapped[str] = mapped_column(String(20), default="basic", nullable=False)
    plan_license_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    plan_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    user = relationship("User", back_populates="preference")
