from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy import text
from app.core.config import settings
from app.core.logging import logger

# Async engine
# SQLite needs connect_args={"check_same_thread": False}
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

async_engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    future=True,
    connect_args=connect_args
)

AsyncSessionLocal = async_sessionmaker(
    bind=async_engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


async def ensure_schema_ready() -> None:
    """Create missing tables and backfill additive user tracking columns safely across SQLite and PostgreSQL."""
    try:
        from app.db.base import Base
        import app.models  # noqa: F401

        async with async_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            dialect = conn.dialect.name
            if dialect == "sqlite":
                res = await conn.execute(text("PRAGMA table_info(users)"))
                existing_cols = {row[1] for row in res.fetchall()}
                statements = []
                if "auth_provider" not in existing_cols:
                    statements.append("ALTER TABLE users ADD COLUMN auth_provider VARCHAR(30) NOT NULL DEFAULT 'email'")
                if "last_login_at" not in existing_cols:
                    statements.append("ALTER TABLE users ADD COLUMN last_login_at DATETIME")
                if "last_login_ip" not in existing_cols:
                    statements.append("ALTER TABLE users ADD COLUMN last_login_ip VARCHAR(64)")
                for stmt in statements:
                    await conn.execute(text(stmt))
            else:
                await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(30) NOT NULL DEFAULT 'email'"))
                await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ"))
                await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_ip VARCHAR(64)"))
    except Exception as e:
        logger.warning(f"Schema readiness check warning: {str(e)}")


async def check_db_connected() -> bool:
    """
    Checks if the database is reachable.
    Used for health / ready probes.
    """
    try:
        async with async_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception as e:
        logger.error(f"Database connectivity check failed: {str(e)}")
        return False
