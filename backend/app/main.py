from contextlib import asynccontextmanager
import os
from pathlib import Path
from fastapi import FastAPI, status, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.logging import logger
from app.core.exceptions import (
    AppException,
    app_exception_handler,
    http_exception_handler,
    generic_exception_handler,
)
from app.db.database import check_db_connected, ensure_schema_ready, get_last_db_error
from app.api.v1.router import api_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.APP_NAME} in {settings.APP_ENV} mode...")
    await ensure_schema_ready()
    db_ok = await check_db_connected()
    if db_ok:
        logger.info("Database connection successfully established.")
    else:
        logger.warning("Database connection check failed on startup.")
    yield
    logger.info(f"Shutting down {settings.APP_NAME}...")


app = FastAPI(
    title=settings.APP_NAME,
    description="FinAIOS — AI-Powered Financial Operating System API",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

@app.middleware("http")
async def security_headers_middleware(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(self), geolocation=()"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
        response.headers["Pragma"] = "no-cache"
    if settings.APP_ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


# GZip compression reduces JSON/AI/ledger payload sizes by ~70-85% on slow networks
app.add_middleware(GZipMiddleware, minimum_size=500)

# CORS Configuration (registered after http middleware so it wraps outermost)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$|^https://[a-zA-Z0-9-]+\.(vercel\.app|onrender\.com)$|^https://(www\.)?shiva404\.in$|^https://appassets\.androidplatform\.net$|^capacitor://localhost$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Admin-Key"],
    expose_headers=["Content-Disposition"],
)

# Central Exception Handlers
app.add_exception_handler(AppException, app_exception_handler)
app.add_exception_handler(StarletteHTTPException, http_exception_handler)
app.add_exception_handler(Exception, generic_exception_handler)


from fastapi.encoders import jsonable_encoder


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request, exc):
    logger.warning(f"Validation error on {request.method} {request.url.path}: {exc.errors()}")
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "success": False,
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid request parameters",
                "details": jsonable_encoder(exc.errors())
            }
        }
    )


# System Health & Readiness Endpoints
@app.get("/health", tags=["Health"], status_code=status.HTTP_200_OK)
async def health_check():
    """Liveness probe to check if the application is running."""
    return {
        "status": "healthy",
        "app": settings.APP_NAME,
        "env": settings.APP_ENV,
        "version": "1.0.0"
    }


@app.get("/ready", tags=["Health"], status_code=status.HTTP_200_OK)
async def readiness_check():
    """Readiness probe checking database connectivity."""
    db_status = await check_db_connected()
    if not db_status:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "unready",
                "database": "disconnected",
                "reason": get_last_db_error() or "database connection failed",
            }
        )
    return {
        "status": "ready",
        "database": "connected"
    }


# Include V1 Router
app.include_router(api_router, prefix=settings.API_V1_STR)

# Optional standalone SPA serving when pre-built dist/ exists alongside backend/
_ENV_DIST = os.environ.get("FINAI_DIST_DIR")
_MAIN_PARENTS = Path(__file__).resolve().parents
_DEFAULT_DIST = (_MAIN_PARENTS[3] / "dist") if len(_MAIN_PARENTS) > 3 else (_MAIN_PARENTS[-1] / "dist")
_DIST_DIR = Path(_ENV_DIST) if _ENV_DIST else _DEFAULT_DIST
if (_DIST_DIR / "index.html").is_file():
    _ASSETS_DIR = _DIST_DIR / "assets"
    if _ASSETS_DIR.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_ASSETS_DIR)), name="frontend-assets")

    _DOWNLOADS_DIR = _DIST_DIR / "downloads"
    if _DOWNLOADS_DIR.is_dir():
        app.mount("/downloads", StaticFiles(directory=str(_DOWNLOADS_DIR)), name="frontend-downloads")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith(("api/", "docs", "redoc", "openapi.json", "health", "ready")):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (_DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and _DIST_DIR.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(_DIST_DIR / "index.html"))
