from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy import text
from app.core.config import settings
from app.core.logging import logger

# Async engine
# SQLite needs check_same_thread=False; external PostgreSQL (Supabase/Render) needs SSL
connect_args = {}
_db_url = str(settings.DATABASE_URL or "")
if _db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif "postgresql+asyncpg://" in _db_url:
    if (".render.com" in _db_url or "supabase.co" in _db_url or "supabase.com" in _db_url) and "ssl=" not in _db_url:
        connect_args["ssl"] = "require"
    if "pooler.supabase.com" in _db_url or ":6543/" in _db_url:
        # Supavisor transaction pooler requires disabling asyncpg prepared statement cache
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_cache_size"] = 0

_engine_kwargs = {
    "echo": False,
    "future": True,
    "connect_args": connect_args,
    "pool_pre_ping": True,
}
if not _db_url.startswith("sqlite"):
    _engine_kwargs["pool_recycle"] = 300
    _engine_kwargs["pool_size"] = 20
    _engine_kwargs["max_overflow"] = 30
    _engine_kwargs["pool_timeout"] = 15

async_engine = create_async_engine(_db_url, **_engine_kwargs)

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
                # Lock down Supabase PostgREST public schema exposure by enabling RLS on all app tables.
                # FastAPI connects as the owner/postgres role, so backend queries remain unaffected.
                for table_name in Base.metadata.tables.keys():
                    safe_name = table_name.replace('"', "")
                    await conn.execute(text(f'ALTER TABLE public."{safe_name}" ENABLE ROW LEVEL SECURITY'))
    except Exception as e:
        logger.warning(f"Schema readiness check warning: {str(e)}")


_LAST_DB_ERROR: str = ""


async def check_db_connected() -> bool:
    """
    Checks if the database is reachable.
    Used for health / ready probes.
    """
    global _LAST_DB_ERROR
    try:
        async with async_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        _LAST_DB_ERROR = ""
        return True
    except Exception as e:
        _LAST_DB_ERROR = f"{type(e).__name__}: {str(e)[:120]}"
        logger.error(f"Database connectivity check failed: {str(e)}")
        return False


def get_last_db_error() -> str:
    return _LAST_DB_ERROR
