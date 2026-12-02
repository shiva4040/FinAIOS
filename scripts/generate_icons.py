#!/usr/bin/env python3
"""
Generate razor-sharp FinAIOS application icons across all platforms:
- Web / PWA: public/favicon.svg, public/icon-192.png, public/icon-512.png, public/apple-touch-icon.png
- Desktop: assets/icons/finaios.ico (Windows), assets/icons/finaios.icns (macOS), assets/icons/finaios-512.png (Linux)
- Android: mobile/android/app/src/main/res/mipmap-*/ic_launcher*.png
- iOS: mobile/ios/Resources/Assets.xcassets/AppIcon.appiconset/
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent


def render_master_icon(size: int = 1024, rounded_circle: bool = False) -> Image.Image:
    scale = 2
    s = size * scale

    # Clean squircle or circle alpha mask
    pad = int(s * 0.04)
    radius = int(s * 0.22)
    mask = Image.new("L", (s, s), 0)
    mdraw = ImageDraw.Draw(mask)
    if rounded_circle:
        mdraw.ellipse([pad, pad, s - pad, s - pad], fill=255)
    else:
        mdraw.rounded_rectangle([pad, pad, s - pad, s - pad], radius=radius, fill=255)

    # Rich dark obsidian -> indigo canvas (composited first inside square, then clipped cleanly by mask)
    canvas = Image.new("RGBA", (s, s), (10, 14, 26, 255))
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse([int(s * 0.42), int(s * 0.02), int(s * 0.98), int(s * 0.58)], fill=(99, 102, 241, 140))
    gdraw.ellipse([int(s * 0.04), int(s * 0.44), int(s * 0.60), int(s * 0.96)], fill=(16, 185, 129, 90))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.14)))
    canvas = Image.alpha_composite(canvas, glow)

    # Subtle inner border highlight strictly inside mask
    cdraw = ImageDraw.Draw(canvas)
    rim_w = max(4, int(s * 0.010))
    if rounded_circle:
        cdraw.ellipse([pad + rim_w, pad + rim_w, s - pad - rim_w, s - pad - rim_w],
                      outline=(148, 163, 184, 55), width=rim_w)
    else:
        cdraw.rounded_rectangle([pad + rim_w, pad + rim_w, s - pad - rim_w, s - pad - rim_w],
                                radius=radius - rim_w, outline=(148, 163, 184, 55), width=rim_w)

    # Crisp emerald financial ascending vector mark (matching FinAI's iconic check-chart)
    p1 = (int(s * 0.23), int(s * 0.52))
    p2 = (int(s * 0.41), int(s * 0.70))
    p3 = (int(s * 0.77), int(s * 0.34))
    stroke_w = int(s * 0.095)

    halo = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(halo)
    hdraw.line([p1, p2, p3], fill=(16, 185, 129, 95), width=int(stroke_w * 1.45), joint="curve")
    halo = halo.filter(ImageFilter.GaussianBlur(radius=int(s * 0.032)))
    canvas = Image.alpha_composite(canvas, halo)
    cdraw = ImageDraw.Draw(canvas)

    cdraw.line([p1, p2, p3], fill=(16, 185, 129, 255), width=stroke_w, joint="curve")
    r_cap = stroke_w // 2
    for pt in (p1, p2, p3):
        cdraw.ellipse([pt[0] - r_cap, pt[1] - r_cap, pt[0] + r_cap, pt[1] + r_cap], fill=(16, 185, 129, 255))

    # Crisp indigo AI orb cleanly floating above the chart trough (zero overlap)
    nx, ny = int(s * 0.54), int(s * 0.31)
    nr = int(s * 0.092)
    cdraw.ellipse([nx - nr, ny - nr, nx + nr, ny + nr], fill=(99, 102, 241, 255))
    inner_r = int(nr * 0.42)
    cdraw.ellipse([nx - inner_r, ny - inner_r, nx + inner_r, ny + inner_r], fill=(224, 231, 255, 245))

    # Clip cleanly with mask onto transparent background
    out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    out.paste(canvas, (0, 0), mask)
    return out.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    master_sq = render_master_icon(1024, rounded_circle=False)
    master_circle = render_master_icon(1024, rounded_circle=True)

    # 1. Desktop icons (Windows .ico, macOS .icns, Linux .png)
    icons_dir = ROOT / "assets" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    master_sq.save(icons_dir / "finaios-1024.png", format="PNG")
    master_sq.resize((512, 512), Image.Resampling.LANCZOS).save(icons_dir / "finaios-512.png", format="PNG")
    master_sq.save(
        icons_dir / "finaios.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    master_sq.save(icons_dir / "finaios.icns", format="ICNS")

    # 2. Web & PWA icons
    pub_dir = ROOT / "public"
    pub_dir.mkdir(parents=True, exist_ok=True)
    master_sq.resize((192, 192), Image.Resampling.LANCZOS).save(pub_dir / "icon-192.png", format="PNG")
    master_sq.resize((512, 512), Image.Resampling.LANCZOS).save(pub_dir / "icon-512.png", format="PNG")
    master_sq.resize((180, 180), Image.Resampling.LANCZOS).save(pub_dir / "apple-touch-icon.png", format="PNG")
    (pub_dir / "favicon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">\n'
        '  <defs>\n'
        '    <linearGradient id="bg" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">\n'
        '      <stop offset="0%" stop-color="#0A0E1A"/>\n'
        '      <stop offset="100%" stop-color="#1E1B4B"/>\n'
        '    </linearGradient>\n'
        '  </defs>\n'
        '  <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#bg)"/>\n'
        '  <rect x="3" y="3" width="58" height="58" rx="13" stroke="rgba(148,163,184,0.22)" stroke-width="1.2"/>\n'
        '  <path d="M15 33L26 45L49 22" stroke="#10B981" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>\n'
        '  <circle cx="34.5" cy="20" r="5.8" fill="#6366F1"/>\n'
        '  <circle cx="34.5" cy="20" r="2.4" fill="#E0E7FF"/>\n'
        '</svg>\n',
        encoding="utf-8",
    )

    # 3. Android mipmap launcher icons (square & round)
    android_res = ROOT / "mobile" / "android" / "app" / "src" / "main" / "res"
    android_sizes = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, px in android_sizes.items():
        d = android_res / folder
        d.mkdir(parents=True, exist_ok=True)
        master_sq.resize((px, px), Image.Resampling.LANCZOS).save(d / "ic_launcher.png", format="PNG")
        master_circle.resize((px, px), Image.Resampling.LANCZOS).save(d / "ic_launcher_round.png", format="PNG")

    # 4. iOS Asset Catalog (AppIcon.appiconset)
    xcassets = ROOT / "mobile" / "ios" / "Resources" / "Assets.xcassets"
    appicon_dir = xcassets / "AppIcon.appiconset"
    appicon_dir.mkdir(parents=True, exist_ok=True)
    (xcassets / "Contents.json").write_text(
        json.dumps({"info": {"version": 1, "author": "xcode"}}, indent=2) + "\n",
        encoding="utf-8",
    )

    ios_specs = [
        ("iphone", "20x20", "2x", 40, "icon-20@2x.png"),
        ("iphone", "20x20", "3x", 60, "icon-20@3x.png"),
        ("iphone", "29x29", "2x", 58, "icon-29@2x.png"),
        ("iphone", "29x29", "3x", 87, "icon-29@3x.png"),
        ("iphone", "40x40", "2x", 80, "icon-40@2x.png"),
        ("iphone", "40x40", "3x", 120, "icon-40@3x.png"),
        ("iphone", "60x60", "2x", 120, "icon-60@2x.png"),
        ("iphone", "60x60", "3x", 180, "icon-60@3x.png"),
        ("ipad", "20x20", "1x", 20, "icon-20.png"),
        ("ipad", "20x20", "2x", 40, "icon-20@2x-ipad.png"),
        ("ipad", "29x29", "1x", 29, "icon-29.png"),
        ("ipad", "29x29", "2x", 58, "icon-29@2x-ipad.png"),
        ("ipad", "40x40", "1x", 40, "icon-40.png"),
        ("ipad", "40x40", "2x", 80, "icon-40@2x-ipad.png"),
        ("ipad", "76x76", "1x", 76, "icon-76.png"),
        ("ipad", "76x76", "2x", 152, "icon-76@2x.png"),
        ("ipad", "83.5x83.5", "2x", 167, "icon-83.5@2x.png"),
        ("ios-marketing", "1024x1024", "1x", 1024, "icon-1024.png"),
    ]
    ios_base = Image.new("RGB", (1024, 1024), (10, 14, 26))
    ios_base.paste(master_sq, (0, 0), master_sq)

    images_meta = []
    for idiom, sz_str, scale_str, px, filename in ios_specs:
        ios_base.resize((px, px), Image.Resampling.LANCZOS).save(appicon_dir / filename, format="PNG")
        images_meta.append({
            "idiom": idiom,
            "size": sz_str,
            "scale": scale_str,
            "filename": filename,
        })

    (appicon_dir / "Contents.json").write_text(
        json.dumps({"images": images_meta, "info": {"version": 1, "author": "xcode"}}, indent=2) + "\n",
        encoding="utf-8",
    )
    print("Regenerated crisp FinAIOS icons across Web, Windows, Linux, macOS, Android, and iOS.")


if __name__ == "__main__":
    main()
