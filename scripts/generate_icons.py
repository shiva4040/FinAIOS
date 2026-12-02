#!/usr/bin/env python3
"""
Generate razor-sharp FinAIOS financial application icons across all platforms:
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

    pad = int(s * 0.04)
    radius = int(s * 0.22)
    mask = Image.new("L", (s, s), 0)
    mdraw = ImageDraw.Draw(mask)
    if rounded_circle:
        mdraw.ellipse([pad, pad, s - pad, s - pad], fill=255)
    else:
        mdraw.rounded_rectangle([pad, pad, s - pad, s - pad], radius=radius, fill=255)

    # Rich financial obsidian-to-navy backdrop with emerald & indigo ambient glow
    canvas = Image.new("RGBA", (s, s), (9, 13, 24, 255))
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse([int(s * 0.38), int(s * 0.04), int(s * 0.96), int(s * 0.62)], fill=(99, 102, 241, 135))
    gdraw.ellipse([int(s * 0.05), int(s * 0.42), int(s * 0.64), int(s * 0.96)], fill=(16, 185, 129, 105))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.14)))
    canvas = Image.alpha_composite(canvas, glow)

    cdraw = ImageDraw.Draw(canvas)
    rim_w = max(4, int(s * 0.010))
    if rounded_circle:
        cdraw.ellipse([pad + rim_w, pad + rim_w, s - pad - rim_w, s - pad - rim_w],
                      outline=(148, 163, 184, 52), width=rim_w)
    else:
        cdraw.rounded_rectangle([pad + rim_w, pad + rim_w, s - pad - rim_w, s - pad - rim_w],
                                radius=radius - rim_w, outline=(148, 163, 184, 52), width=rim_w)

    # Crisp Financial Bar Chart Columns (ascending left-to-right on shared ledger baseline)
    base_y = int(s * 0.77)
    bar_w = int(s * 0.13)
    bar_r = int(bar_w * 0.34)
    bars = [
        (int(s * 0.22), int(s * 0.56), (99, 102, 241, 255)),   # Indigo bar
        (int(s * 0.43), int(s * 0.45), (56, 189, 248, 255)),   # Sky cyan bar
        (int(s * 0.64), int(s * 0.34), (16, 185, 129, 255)),   # Emerald bar
    ]

    # Subtle chart glow
    bar_glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    bgdraw = ImageDraw.Draw(bar_glow)
    for bx, top_y, col in bars:
        bgdraw.rounded_rectangle([bx, top_y, bx + bar_w, base_y], radius=bar_r, fill=(col[0], col[1], col[2], 85))
    bar_glow = bar_glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.025)))
    canvas = Image.alpha_composite(canvas, bar_glow)
    cdraw = ImageDraw.Draw(canvas)

    for bx, top_y, col in bars:
        cdraw.rounded_rectangle([bx, top_y, bx + bar_w, base_y], radius=bar_r, fill=col)

    # Crisp upward financial trend arrow ascending across the columns (↗)
    ax1, ay1 = int(s * 0.24), int(s * 0.43)
    ax2, ay2 = int(s * 0.48), int(s * 0.31)
    ax3, ay3 = int(s * 0.74), int(s * 0.20)
    arrow_w = int(s * 0.042)
    cap_r = arrow_w // 2

    cdraw.line([(ax1, ay1), (ax2, ay2), (ax3, ay3)], fill=(248, 250, 252, 245), width=arrow_w, joint="curve")
    for pt in ((ax1, ay1), (ax2, ay2), (ax3, ay3)):
        cdraw.ellipse([pt[0] - cap_r, pt[1] - cap_r, pt[0] + cap_r, pt[1] + cap_r], fill=(248, 250, 252, 245))

    # Arrowhead chevron at (ax3, ay3)
    head_len = int(s * 0.095)
    cdraw.line([(ax3 - head_len, ay3 - int(s * 0.012)), (ax3, ay3), (ax3 - int(s * 0.015), ay3 + head_len)],
               fill=(248, 250, 252, 245), width=arrow_w, joint="curve")

    # Subtle ledger baseline beneath bars
    cdraw.rounded_rectangle(
        [int(s * 0.20), base_y + int(s * 0.03), int(s * 0.80), base_y + int(s * 0.055)],
        radius=int(s * 0.012),
        fill=(148, 163, 184, 140),
    )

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
        '      <stop offset="0%" stop-color="#090D18"/>\n'
        '      <stop offset="100%" stop-color="#1E1B4B"/>\n'
        '    </linearGradient>\n'
        '  </defs>\n'
        '  <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#bg)"/>\n'
        '  <rect x="3" y="3" width="58" height="58" rx="13" stroke="rgba(148,163,184,0.22)" stroke-width="1.2"/>\n'
        '  <rect x="14" y="36" width="8.5" height="13.5" rx="3" fill="#6366F1"/>\n'
        '  <rect x="27.5" y="29" width="8.5" height="20.5" rx="3" fill="#38BDF8"/>\n'
        '  <rect x="41" y="22" width="8.5" height="27.5" rx="3" fill="#10B981"/>\n'
        '  <path d="M15 27.5L31 20L47.5 13" stroke="#F8FAFC" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>\n'
        '  <path d="M41.5 12.2L47.5 13L46.5 19" stroke="#F8FAFC" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>\n'
        '  <rect x="13" y="51.5" width="38" height="1.8" rx="0.9" fill="#94A3B8" fill-opacity="0.55"/>\n'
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
    ios_base = Image.new("RGB", (1024, 1024), (9, 13, 24))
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
    print("Generated new Financial Bar & Growth Arrow FinAIOS icons across all platforms.")


if __name__ == "__main__":
    main()
