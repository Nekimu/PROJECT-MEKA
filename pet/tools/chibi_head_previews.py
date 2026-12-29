"""Hojas de contacto PNG para revisar a ojo las cabezas de `chibi_head_exprs.py`."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

try:
    from pet.tools.chibi_scenes import SKINS_DIR, load_rgba
except ImportError:
    from chibi_scenes import SKINS_DIR, load_rgba

SKIN_ORDER = ("hana", "kiriko", "2b", "marin", "yotsuba")


def _compose_doll(skin_dir: Path, body_rel: str, head_name: str, size: int = 320) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if (hb := skin_dir / "parts" / "hair_back.webp").is_file():
        canvas.alpha_composite(load_rgba(hb, size=size, frame_idx=0))
    canvas.alpha_composite(load_rgba(skin_dir / body_rel, size=size, frame_idx=0))
    canvas.alpha_composite(
        load_rgba(skin_dir / "heads" / f"{head_name}.webp", size=size, frame_idx=0)
    )
    return canvas


def render_preview_sheets(preview_dir: Path, skins_dir: Path = SKINS_DIR) -> list[Path]:
    """Genera hojas de contacto PNG limpias para validación visual de arquetipos Fase B."""
    preview_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    configs = (
        (
            "fase_b_arquetipos_default.png",
            "bodies/standing.webp",
            ("default", "default_happy", "default_surprise", "default_down"),
            ("Base (neutral)", "Happy", "Surprise", "Down"),
        ),
        (
            "fase_b_arquetipos_headset.png",
            "bodies/seated_sofa_pad.webp",
            (
                "gaming_headset",
                "gaming_headset_happy",
                "gaming_headset_surprise",
                "gaming_headset_down",
            ),
            ("Headset (base)", "Happy", "Surprise", "Down"),
        ),
        (
            "fase_b_arquetipos_glasses.png",
            "bodies/seated_desk.webp",
            ("focus_glasses", "focus_glasses_happy", "focus_glasses_down"),
            ("Lentes (base)", "Happy", "Down"),
        ),
    )
    cell_w, cell_h, left_w, top_h = 224, 232, 92, 42
    for fname, body_rel, heads, labels in configs:
        im = Image.new(
            "RGBA",
            (left_w + len(heads) * cell_w + 16, top_h + len(SKIN_ORDER) * cell_h + 16),
            (16, 20, 32, 255),
        )
        draw = ImageDraw.Draw(im)
        for c, lbl in enumerate(labels):
            draw.text((left_w + c * cell_w + 54, 14), lbl, fill=(214, 228, 255, 255))
        for r, skin_id in enumerate(SKIN_ORDER):
            y0 = top_h + r * cell_h
            draw.text((16, y0 + 106), skin_id.upper(), fill=(252, 211, 140, 255))
            sdir = skins_dir / skin_id
            for c, hname in enumerate(heads):
                x0 = left_w + c * cell_w
                draw.rounded_rectangle(
                    (x0 + 6, y0 + 6, x0 + cell_w - 6, y0 + cell_h - 6),
                    radius=16,
                    fill=(24, 30, 48, 255),
                    outline=(56, 70, 104, 255),
                )
                if (sdir / "heads" / f"{hname}.webp").is_file():
                    crop = (
                        _compose_doll(sdir, body_rel, hname, 320)
                        .crop((40, 12, 280, 292))
                        .resize((184, 214), Image.Resampling.LANCZOS)
                    )
                    im.alpha_composite(crop, (x0 + (cell_w - 184) // 2, y0 + 10))
        out_path = preview_dir / fname
        im.convert("RGB").save(out_path, optimize=True)
        saved.append(out_path)

    all_heads = (
        ("default_happy", "def / happy"),
        ("default_surprise", "def / surp"),
        ("default_down", "def / down"),
        ("gaming_headset_happy", "hs / happy"),
        ("gaming_headset_surprise", "hs / surp"),
        ("gaming_headset_down", "hs / down"),
        ("focus_glasses_happy", "gl / happy"),
        ("focus_glasses_down", "gl / down"),
    )
    cw, ch = 156, 156
    master = Image.new(
        "RGBA", (88 + len(all_heads) * cw + 12, 42 + len(SKIN_ORDER) * ch + 12), (14, 18, 30, 255)
    )
    mdraw = ImageDraw.Draw(master)
    for c, (_, lbl) in enumerate(all_heads):
        mdraw.text((88 + c * cw + 34, 14), lbl, fill=(196, 222, 255, 255))
    for r, skin_id in enumerate(SKIN_ORDER):
        y0 = 42 + r * ch
        mdraw.text((14, y0 + 68), skin_id.upper(), fill=(252, 211, 140, 255))
        sdir = skins_dir / skin_id
        for c, (hname, _) in enumerate(all_heads):
            x0 = 88 + c * cw
            mdraw.rounded_rectangle(
                (x0 + 4, y0 + 4, x0 + cw - 4, y0 + ch - 4),
                radius=12,
                fill=(24, 30, 48, 255),
                outline=(52, 66, 98, 255),
            )
            if (hp := sdir / "heads" / f"{hname}.webp").is_file():
                crop = (
                    load_rgba(hp, 320, 0)
                    .crop((54, 16, 266, 218))
                    .resize((142, 136), Image.Resampling.LANCZOS)
                )
                master.alpha_composite(crop, (x0 + 7, y0 + 10))
    master_path = preview_dir / "fase_b_40_arquetipos_closeup.png"
    master.convert("RGB").save(master_path, optimize=True)
    saved.append(master_path)
    return saved
