"""Generate every Lexaro icon from the master glyph.

The master is public/brand/go-glyph.png: the brush-calligraphy 語, white on a
transparent background. Each icon is that glyph on the brand indigo.

    python frontend/scripts/generate-icons.py

Writes (paths relative to the repo root):
    frontend/public/favicon.ico                  16/32/48, rounded tile
    frontend/public/icons/icon-192x192.png       full-bleed square
    frontend/public/icons/icon-512x512.png       full-bleed square
    frontend/public/icons/apple-touch-icon.png   180, full-bleed (iOS rounds it)
    ios/Lexaro/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
GLYPH = PUBLIC / "brand" / "go-glyph.png"
IOS_ICON = ROOT / "ios" / "Lexaro" / "Resources" / "Assets.xcassets" / "AppIcon.appiconset" / "AppIcon-1024.png"

INDIGO = (0x35, 0x49, 0xB8, 255)  # primary.main in frontend/app/_lib/theme.ts
SUPERSAMPLE = 4


def glyph_mask(width: int) -> Image.Image:
    """The glyph's alpha, scaled to `width`, with edges re-sharpened after upscaling."""
    alpha = Image.open(GLYPH).convert("RGBA").split()[3]
    height = round(alpha.height * width / alpha.width)
    scaled = alpha.resize((width, height), Image.LANCZOS)
    if width > alpha.width:
        # Upscaling softens the edges; a gentle contrast curve tightens them back up.
        scaled = scaled.point(lambda v: max(0, min(255, round((v - 128) * 1.6 + 128))))
    return scaled


def render(size: int, glyph_ratio: float, radius_ratio: float, alpha_bg: bool = True) -> Image.Image:
    """One icon at `size` px: indigo tile, glyph `glyph_ratio` of the width, centred."""
    big = size * SUPERSAMPLE
    mode = "RGBA" if alpha_bg else "RGB"
    canvas = Image.new(mode, (big, big), (0, 0, 0, 0) if alpha_bg else INDIGO[:3])
    tile = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(tile).rounded_rectangle(
        (0, 0, big - 1, big - 1), radius=round(big * radius_ratio), fill=INDIGO
    )
    canvas.paste(tile, (0, 0), tile)

    mask = glyph_mask(round(big * glyph_ratio))
    white = Image.new("RGBA", mask.size, (255, 255, 255, 255))
    # Optical centring: the glyph's weight sits low, so nudge it up slightly.
    x = (big - mask.width) // 2
    y = (big - mask.height) // 2 - round(big * 0.01)
    canvas.paste(white, (x, y), mask)
    return canvas.resize((size, size), Image.LANCZOS)


def main() -> None:
    (PUBLIC / "icons").mkdir(exist_ok=True)

    # Favicon: rounded tile, glyph as large as it can be so it survives 16px.
    favicon_sizes = [16, 32, 48]
    frames = [render(s, glyph_ratio=0.84 if s <= 16 else 0.78, radius_ratio=0.22) for s in favicon_sizes]
    frames[-1].save(PUBLIC / "favicon.ico", sizes=[(s, s) for s in favicon_sizes], append_images=frames[:-1])

    # Full-bleed squares: platforms apply their own corner mask, so leave room around the glyph.
    for size in (192, 512):
        render(size, glyph_ratio=0.66, radius_ratio=0, alpha_bg=False).save(
            PUBLIC / "icons" / f"icon-{size}x{size}.png", optimize=True
        )
    render(180, glyph_ratio=0.66, radius_ratio=0, alpha_bg=False).save(
        PUBLIC / "icons" / "apple-touch-icon.png", optimize=True
    )

    # App Store icon: 1024, opaque, no rounding (Apple rejects alpha).
    render(1024, glyph_ratio=0.64, radius_ratio=0, alpha_bg=False).save(IOS_ICON, optimize=True)

    print("Icons written.")


if __name__ == "__main__":
    main()
