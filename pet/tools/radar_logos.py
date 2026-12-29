"""Compilador de logos de franquicias del Radar de Novedades para MEKA.

Lee los logos de `assets/referencias-iconos/` y genera iconos 64x64 WebP optimizados
(<= 15 KB cada uno) en `pet/web/assets/radar-logos/` para notificaciones y banners.

Uso:
    python pet/tools/radar_logos.py [--size 64]
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent.parent
SRC_DIR = ROOT / "assets" / "referencias-iconos"
OUT_DIR = ROOT / "pet" / "web" / "assets" / "radar-logos"
MAX_LOGO_KB = 15.0


@dataclass(frozen=True)
class LogoSpec:
    """Configuración de fuente, salida y estrategia de recorte por franquicia."""

    logo_id: str
    src_name: str
    mode: str
    bg_rgba: tuple[int, int, int, int] = (0, 0, 0, 0)
    margin: int = 5


LOGO_SPECS: tuple[LogoSpec, ...] = (
    LogoSpec("fortnite", "Fornite.jpg", "cover"),
    LogoSpec("zenless", "Zenless.jpg", "cover"),
    LogoSpec("genshin", "genshin.jpg", "cover"),
    LogoSpec("nikke", "Nikke.png", "cover"),
    LogoSpec("overwatch", "overwatch.png", "cutout_white", margin=4),
    LogoSpec("hello_kitty", "hello kitty.png", "cutout_white", margin=4),
    LogoSpec("cyberpunk", "cyberpunk.jpg", "cutout_white", bg_rgba=(16, 19, 30, 255), margin=4),
    LogoSpec("stellar_blade", "stellar blade.jpg", "light_tile", bg_rgba=(248, 250, 252, 255)),
    LogoSpec("efootball", "efutbol.png", "light_tile", bg_rgba=(248, 250, 252, 255)),
    LogoSpec("chainsaw_man", "chain saw man.jpg", "light_tile", bg_rgba=(248, 250, 252, 255)),
    LogoSpec(
        "my_dress_up_darling",
        "my dress up darling.png",
        "light_tile",
        bg_rgba=(248, 250, 252, 255),
    ),
    LogoSpec("ghibli", "Ghibli.png", "light_tile", bg_rgba=(248, 250, 252, 255)),
    LogoSpec("snoopy", "snoopy.jpg", "light_tile", bg_rgba=(248, 250, 252, 255)),
    LogoSpec(
        "sabrina_carpenter", "sabrina carpenter.jpg", "light_tile", bg_rgba=(248, 250, 252, 255)
    ),
    LogoSpec("antigravity", "Antigravity.png", "dark_tile", bg_rgba=(10, 12, 18, 255), margin=5),
    LogoSpec("claude", "claude.png", "light_tile", bg_rgba=(248, 250, 252, 255), margin=5),
    LogoSpec("chatgpt", "chatgpt.png", "light_tile", bg_rgba=(248, 250, 252, 255), margin=5),
    LogoSpec("gemini", "gemini.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=5),
    LogoSpec("the_weeknd", "the weekend.jpg", "dark_tile", bg_rgba=(13, 14, 18, 255), margin=5),
    LogoSpec(
        "fuerza_regida", "fuerza regida.jpg", "dark_tile", bg_rgba=(12, 12, 16, 255), margin=4
    ),
    LogoSpec("joji", "joji.png", "dark_tile", bg_rgba=(10, 12, 18, 255), margin=4),
    LogoSpec("bruno_mars", "bruno mars.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=4),
    LogoSpec(
        "tito_doble_p", "tito doble p.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=4
    ),
    LogoSpec(
        "hatsune_miku", "hatsune miku.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3
    ),
    LogoSpec(
        "nier_automata", "nier automata.png", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3
    ),
    LogoSpec(
        "street_fighter", "street fighter.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3
    ),
    LogoSpec(
        "stardew_valley", "stardew valley.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=4
    ),
    LogoSpec(
        "resident_evil", "resident evil.jpg", "dark_tile", bg_rgba=(12, 12, 16, 255), margin=4
    ),
    LogoSpec("silent_hill", "silent hill.png", "dark_tile", bg_rgba=(10, 12, 16, 255), margin=4),
    LogoSpec(
        "the_last_of_us", "the last of us.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3
    ),
    LogoSpec("frieren", "frieren.png", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3),
    LogoSpec(
        "quintillizas", "quintillizas.png", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3
    ),
    LogoSpec("komi_san", "komi san.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=4),
    LogoSpec("overlord", "overlod.jpg", "light_tile", bg_rgba=(248, 250, 252, 255), margin=3),
)


def _crop_nonwhite_or_opaque(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    arr = np.asarray(rgba)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    fg = (a > 32) & ~((r > 236) & (g > 236) & (b > 236))
    ys, xs = np.where(fg)
    if len(ys) == 0:
        return rgba
    return rgba.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def _crop_nondark_or_opaque(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    arr = np.asarray(rgba)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    fg = (a > 32) & ((r > 28) | (g > 28) | (b > 28))
    ys, xs = np.where(fg)
    if len(ys) == 0:
        return rgba
    return rgba.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def _cutout_white_outer(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    arr = np.asarray(rgba, dtype=np.int16)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    cand = (a < 48) | ((r > 232) & (g > 232) & (b > 232))

    cand_im = Image.fromarray(np.where(cand, 255, 0).astype(np.uint8), mode="L")
    padded = Image.new("L", (cand_im.width + 2, cand_im.height + 2), 255)
    padded.paste(cand_im, (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    bg_mask = np.asarray(padded)[1:-1, 1:-1] == 128

    fg_im = Image.fromarray((~bg_mask).astype(np.uint8) * 255, mode="L")
    smooth_a = np.asarray(fg_im.filter(ImageFilter.GaussianBlur(radius=0.55)), dtype=np.float32)
    out = np.asarray(rgba, dtype=np.float32).copy()
    out[:, :, 3] = np.where(bg_mask, 0.0, np.minimum(out[:, :, 3], smooth_a))
    clean = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGBA")

    ys, xs = np.where(np.asarray(clean)[:, :, 3] > 24)
    if len(ys) == 0:
        return clean
    return clean.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def _fit_centered(
    fg: Image.Image, size: int, margin: int, bg_rgba: tuple[int, int, int, int]
) -> Image.Image:
    inner = max(1, size - 2 * margin)
    w, h = fg.size
    scale = min(inner / max(1, w), inner / max(1, h))
    nw = max(1, round(w * scale))
    nh = max(1, round(h * scale))
    resized = fg.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), bg_rgba)
    canvas.alpha_composite(resized, ((size - nw) // 2, (size - nh) // 2))
    return canvas


def render_logo(spec: LogoSpec, src_dir: Path = SRC_DIR, size: int = 64) -> Image.Image:
    """Procesa un logo fuente según su estrategia visual al lienzo cuadrado `size`."""
    src_path = src_dir / spec.src_name
    if not src_path.is_file():
        raise FileNotFoundError(f"No existe el logo fuente: {src_path}")

    with Image.open(src_path) as im:
        rgba = im.convert("RGBA")

    if spec.mode == "cover":
        w, h = rgba.size
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        cropped = rgba.crop((left, top, left + side, top + side))
        return cropped.resize((size, size), Image.Resampling.LANCZOS)

    if spec.mode == "cutout_white":
        if spec.logo_id == "cyberpunk" and min(rgba.size) > 32:
            rgba = rgba.crop((6, 6, rgba.width - 6, rgba.height - 6))
        fg = _cutout_white_outer(rgba)
        return _fit_centered(fg, size=size, margin=spec.margin, bg_rgba=spec.bg_rgba)

    if spec.mode == "light_tile":
        fg = _crop_nonwhite_or_opaque(rgba)
        return _fit_centered(fg, size=size, margin=spec.margin, bg_rgba=spec.bg_rgba)

    if spec.mode == "dark_tile":
        fg = _crop_nondark_or_opaque(rgba)
        return _fit_centered(fg, size=size, margin=spec.margin, bg_rgba=spec.bg_rgba)

    raise ValueError(f"Modo desconocido en LogoSpec: {spec.mode}")


def compile_radar_logos(
    src_dir: Path = SRC_DIR,
    out_dir: Path = OUT_DIR,
    size: int = 64,
) -> dict[Path, float]:
    """Compila todos los logos declarados en `LOGO_SPECS` y valida su presupuesto."""
    out_dir.mkdir(parents=True, exist_ok=True)
    report: dict[Path, float] = {}
    expected_names = {f"{spec.logo_id}.webp" for spec in LOGO_SPECS}

    for stale in out_dir.glob("*.webp"):
        if stale.name not in expected_names:
            stale.unlink()

    for spec in LOGO_SPECS:
        rendered = render_logo(spec, src_dir=src_dir, size=size)
        dst = out_dir / f"{spec.logo_id}.webp"
        rendered.save(dst, format="WEBP", quality=88, method=6, minimize_size=True)
        kb = dst.stat().st_size / 1024.0
        if kb > MAX_LOGO_KB:
            raise ValueError(f"{dst.name} supera {MAX_LOGO_KB:.1f} KB ({kb:.1f} KB)")
        report[dst] = kb
    return report


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--size", type=int, default=64, help="Tamaño cuadrado en píxeles (64)")
    args = parser.parse_args(argv)

    outputs = compile_radar_logos(size=args.size)
    print(
        f"[radar_logos] {len(outputs)} logos WebP generados ({sum(outputs.values()):.1f} KB total)"
    )


if __name__ == "__main__":
    main()
