"""
Builds a clean, self-contained, cross-platform FinAI distributable zip package
into public/downloads/FinAI-CrossPlatform-Package.zip (no .env secrets, no .db files,
no node_modules, no .git, no __pycache__).
"""
import os
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
OUTPUT_ZIP = ROOT_DIR / "public" / "downloads" / "FinAI-CrossPlatform-Package.zip"

INCLUDE_TOP_DIRS = ["dist", "backend", "src", "public"]
INCLUDE_ROOT_FILES = [
    "launch.py",
    "desktop_entry.py",
    "start_finai.bat",
    "start_finai.sh",
    "package.json",
    "package-lock.json",
    "index.html",
    "vite.config.js",
    "tailwind.config.js",
    "postcss.config.js",
    "vercel.json",
    "README.md",
]

EXCLUDE_DIR_NAMES = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    "downloads",
}
EXCLUDE_FILE_NAMES = {".env", "finai.db"}
EXCLUDE_SUFFIXES = {".db", ".sqlite3", ".pyc", ".pyo", ".log"}


def should_skip(path: Path) -> bool:
    for part in path.parts:
        if part in EXCLUDE_DIR_NAMES:
            return True
    if path.name in EXCLUDE_FILE_NAMES:
        return True
    if path.suffix.lower() in EXCLUDE_SUFFIXES:
        return True
    return False


def build_package() -> None:
    OUTPUT_ZIP.parent.mkdir(parents=True, exist_ok=True)
    if OUTPUT_ZIP.exists():
        OUTPUT_ZIP.unlink()

    file_count = 0
    with zipfile.ZipFile(OUTPUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for fname in INCLUDE_ROOT_FILES:
            fpath = ROOT_DIR / fname
            if fpath.is_file():
                zf.write(fpath, arcname=f"FinAI/{fname}")
                file_count += 1

        for dname in INCLUDE_TOP_DIRS:
            dpath = ROOT_DIR / dname
            if not dpath.is_dir():
                continue
            for root, dirs, files in os.walk(dpath):
                dirs[:] = [d for d in dirs if d not in EXCLUDE_DIR_NAMES]
                root_path = Path(root)
                for file in files:
                    fpath = root_path / file
                    rel = fpath.relative_to(ROOT_DIR)
                    if should_skip(rel):
                        continue
                    zf.write(fpath, arcname=f"FinAI/{rel.as_posix()}")
                    file_count += 1

    size_kb = OUTPUT_ZIP.stat().st_size / 1024
    print(f"Created {OUTPUT_ZIP} ({file_count} files, {size_kb:.1f} KB)")


if __name__ == "__main__":
    build_package()
