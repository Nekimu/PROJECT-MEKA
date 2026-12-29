"""Generador de arquetipos faciales animados Paper-Doll v2.1 (Fase B).

Compila las 40 cabezas expresivas WebP (`<= 80 KB`, `>= 3` frames `ANMF`, `320x320`,
mentón bloqueado en `(160, neck_y)` sin residuos bajo el cuello) para las 5 skins:
- `heads/default_{happy,surprise,down}.webp` (15 WebP desde `assets/`, 0 arte AI).
- `heads/gaming_headset_{happy,surprise,down}.webp` (15 WebP: Hana nativa + hojas diseñadas).
- `heads/focus_glasses_{happy,down}.webp` (10 WebP desde hojas diseñadas con destello).

Uso:
    python pet/tools/chibi_head_exprs.py [--expr-sheets-dir <dir>] [--preview-dir <dir>]
"""

from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

try:
    from pet.tools.chibi_doll_anim import (
        GLASSES_GLINT_STRENGTHS,
        HEADSET_LED_PULSES,
        _align_pack_frame_to_neck,
        apply_glasses_specular_glint,
        apply_headset_led_pulse,
        save_animated_webp,
    )
    from pet.tools.chibi_scenes import (
        DOLL_SPECS,
        SKINS_DIR,
        PaperDollSpec,
        align_designed_head,
        load_rgba,
        remove_chroma_bg,
        shift_image,
        split_body_and_head,
    )
    from pet.tools.chibi_studio import ASSETS_DIR, CHARACTER_PACKS, load_character_frames
except ImportError:
    from chibi_doll_anim import (
        GLASSES_GLINT_STRENGTHS,
        HEADSET_LED_PULSES,
        _align_pack_frame_to_neck,
        apply_glasses_specular_glint,
        apply_headset_led_pulse,
        save_animated_webp,
    )
    from chibi_scenes import (
        DOLL_SPECS,
        SKINS_DIR,
        PaperDollSpec,
        align_designed_head,
        load_rgba,
        remove_chroma_bg,
        shift_image,
        split_body_and_head,
    )
    from chibi_studio import ASSETS_DIR, CHARACTER_PACKS, load_character_frames

SKIN_ORDER = ("hana", "kiriko", "2b", "marin", "yotsuba")
HEADSET_EXPRS = ("happy", "surprise", "down")
GLASSES_EXPRS = ("happy", "down")

DEFAULT_EXPR_FRAMES: dict[str, dict[str, tuple[int, ...]]] = {
    "hana": {"happy": (3, 3, 8, 8, 10, 3), "surprise": (9, 9, 7, 9, 9, 0), "down": (2, 2, 2, 2, 2, 2)},
    "kiriko": {"happy": (3, 7, 7, 8, 7, 3), "surprise": (9, 9, 4, 9, 9, 0), "down": (2, 2, 10, 10, 2, 2)},
    "2b": {"happy": (3, 8, 6, 6, 8, 3), "surprise": (7, 7, 9, 7, 7, 9), "down": (10, 11, 11, 2, 10, 11)},
    "marin": {"happy": (3, 7, 7, 8, 7, 3), "surprise": (9, 9, 4, 9, 9, 0), "down": (2, 2, 10, 10, 2, 2)},
    "yotsuba": {"happy": (3, 7, 8, 8, 7, 3), "surprise": (9, 9, 4, 9, 9, 0), "down": (2, 2, 10, 10, 2, 2)},
}

EXPR_DURATION_MS = {"happy": 240, "surprise": 210, "down": 320}
BLUSH_PULSES = (0.15, 0.45, 0.85, 1.0, 0.65, 0.25)
SURPRISE_PULSES = (0.20, 0.85, 1.0, 0.60, 0.90, 0.30)
GLOOM_PULSES = (0.20, 0.42, 0.72, 0.95, 0.62, 0.32)


def _keep_main_component(im: Image.Image, seed_xy: tuple[int, int] | None = None) -> Image.Image:
    """Conserva únicamente la isla alfa principal (elimina corazones/chispas/manos sueltas)."""
    arr = np.asarray(im, dtype=np.uint8).copy()
    mask = arr[:, :, 3] > 28
    h, w = mask.shape
    if not np.any(mask):
        return im.copy()
    visited = np.zeros((h, w), dtype=bool)
    best_mask: np.ndarray | None = None
    best_area = 0

    def _bfs(sy: int, sx: int) -> np.ndarray:
        comp = np.zeros((h, w), dtype=bool)
        q: deque[tuple[int, int]] = deque([(sy, sx)])
        visited[sy, sx] = comp[sy, sx] = True
        while q:
            cy, cx = q.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = comp[ny, nx] = True
                    q.append((ny, nx))
        return comp

    if seed_xy is not None:
        sx0, sy0 = seed_xy
        y0, x0 = max(0, sy0 - 28), max(0, sx0 - 28)
        ys, xs = np.where(mask[y0 : min(h, sy0 + 28), x0 : min(w, sx0 + 28)])
        if len(ys):
            comp = _bfs(y0 + int(ys[0]), x0 + int(xs[0]))
            if int(comp.sum()) > 1200:
                best_mask = comp

    if best_mask is None:
        ys, xs = np.where(mask)
        for py, px in zip(ys[::4], xs[::4], strict=False):
            if visited[py, px]:
                continue
            comp = _bfs(int(py), int(px))
            area = int(comp.sum())
            if area > best_area:
                best_area, best_mask = area, comp

    if best_mask is None:
        return im.copy()
    keep = np.asarray(Image.fromarray(np.where(best_mask, 255, 0).astype(np.uint8), "L").filter(ImageFilter.MaxFilter(5))) > 128
    arr[~keep] = (0, 0, 0, 0)
    return Image.fromarray(arr, mode="RGBA")


def _trim_to_ref_envelope(head_im: Image.Image, ref_head: Image.Image, margin_px: int = 13) -> Image.Image:
    """Recorta manos o trazos periféricos fuera de la silueta dilatada de `ref_head`."""
    h_arr = np.asarray(head_im, dtype=np.uint8).copy()
    ref_mask = Image.fromarray(np.where(np.asarray(ref_head)[:, :, 3] > 28, 255, 0).astype(np.uint8), "L")
    k = max(3, (margin_px // 2) * 2 + 1)
    env_ok = np.asarray(ref_mask.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MaxFilter(k))) > 128
    h_arr[~env_ok] = (0, 0, 0, 0)
    return Image.fromarray(h_arr, mode="RGBA")


def _align_head_to_ref_xy(head_im: Image.Image, ref_head: Image.Image, spec: PaperDollSpec) -> Image.Image:
    """Bloquea tanto el centro X como el mentón Y al pivote exacto de `ref_head`."""
    h_arr, r_arr = np.asarray(head_im), np.asarray(ref_head)
    _, hx = np.where(h_arr[:, :, 3] > 40)
    _, rx = np.where(r_arr[:, :, 3] > 40)
    if len(hx) == 0 or len(rx) == 0:
        return head_im
    dx = int(np.clip(round(float(rx.mean()) - float(hx.mean())), -12, 12))
    h_cy, _ = np.where(h_arr[:, 142:178, 3] > 60)
    r_cy, _ = np.where(r_arr[:, 142:178, 3] > 60)
    dy = int(np.clip(int(r_cy.max()) - int(h_cy.max()), -12, 12)) if len(h_cy) and len(r_cy) else 0
    return split_body_and_head(shift_image(head_im, dx, dy), neck_y=spec.neck_y, outer_lift=spec.outer_lift)[1]


def apply_happy_blush_pulse(head_im: Image.Image, neck_y: int, strength: float) -> Image.Image:
    """Acentúa suavemente el rubor cálido en mejillas (sin tapar ojos ni contornos)."""
    if strength <= 0.01:
        return head_im.copy()
    arr = np.asarray(head_im, dtype=np.float32).copy()
    yy, xx = np.mgrid[0 : arr.shape[0], 0 : arr.shape[1]].astype(np.float32)
    cy = float(neck_y - 31)
    blush = np.exp(-(((xx - 134.0) / 14.0) ** 2 + ((yy - cy) / 8.5) ** 2)) + np.exp(
        -(((xx - 186.0) / 14.0) ** 2 + ((yy - cy) / 8.5) ** 2)
    )
    factor = np.clip(blush * (0.14 * strength), 0.0, 0.16)
    mask = (arr[:, :, 3] > 120) & (arr[:, :, 0] > 155) & (arr[:, :, 1] > 110) & (factor > 0.008)
    if np.any(mask):
        arr[mask, 0] = np.clip(arr[mask, 0] + (255.0 - arr[mask, 0]) * factor[mask], 0, 255)
        arr[mask, 1] = np.clip(arr[mask, 1] * (1.0 - 0.55 * factor[mask]), 0, 255)
        arr[mask, 2] = np.clip(arr[mask, 2] * (1.0 - 0.35 * factor[mask]), 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def apply_surprise_pop_pulse(head_im: Image.Image, neck_y: int, strength: float) -> Image.Image:
    """Añade un destello cálido muy sutil en el contorno superior para dinamismo de sorpresa."""
    if strength <= 0.01:
        return head_im.copy()
    arr = np.asarray(head_im, dtype=np.float32).copy()
    yy, xx = np.mgrid[0 : arr.shape[0], 0 : arr.shape[1]].astype(np.float32)
    factor = np.exp(-(((xx - 160.0) / 52.0) ** 2 + ((yy - float(neck_y - 72)) / 36.0) ** 2)) * (0.075 * strength)
    mask = (arr[:, :, 3] > 120) & (factor > 0.005)
    if np.any(mask):
        for ch, target in ((0, 255.0), (1, 250.0), (2, 235.0)):
            arr[mask, ch] = np.clip(arr[mask, ch] + (target - arr[mask, ch]) * factor[mask], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def apply_down_gloom_pulse(head_im: Image.Image, neck_y: int, strength: float) -> Image.Image:
    """Aplica sombra anime fría tenue en la zona superior del rostro (sin tapar facciones)."""
    if strength <= 0.01:
        return head_im.copy()
    arr = np.asarray(head_im, dtype=np.float32).copy()
    yy, xx = np.mgrid[0 : arr.shape[0], 0 : arr.shape[1]].astype(np.float32)
    y_top, y_mid = float(neck_y - 108), float(neck_y - 42)
    vert = np.clip((y_mid - yy) / max(1.0, y_mid - y_top), 0.0, 1.0) ** 1.35
    factor = vert * np.exp(-(((xx - 160.0) / 58.0) ** 2)) * (0.19 * strength)
    mask = (arr[:, :, 3] > 120) & (factor > 0.008)
    if np.any(mask):
        arr[mask, 0] = np.clip(arr[mask, 0] * (1.0 - 0.85 * factor[mask]) + 32.0 * factor[mask], 0, 255)
        arr[mask, 1] = np.clip(arr[mask, 1] * (1.0 - 0.75 * factor[mask]) + 46.0 * factor[mask], 0, 255)
        arr[mask, 2] = np.clip(arr[mask, 2] * (1.0 - 0.35 * factor[mask]) + 96.0 * factor[mask], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def slice_expression_sheet(sheet_rgba: Image.Image, expected_count: int) -> list[Image.Image]:
    """Recorta una hoja horizontal 1xN (con fondo ya transparente) en N cabezas limpias."""
    col_mass = (np.asarray(sheet_rgba)[:, :, 3] > 48).sum(axis=0)
    spans: list[tuple[int, int]] = []
    in_span, start = False, 0
    for x, count in enumerate(col_mass):
        if count > 4 and not in_span:
            in_span, start = True, x
        elif count <= 4 and in_span:
            in_span = False
            if x - start >= 24:
                spans.append((start, x))
    if in_span and len(col_mass) - start >= 24:
        spans.append((start, len(col_mass)))
    if len(spans) > expected_count:
        spans = sorted(sorted(spans, key=lambda s: s[1] - s[0], reverse=True)[:expected_count], key=lambda s: s[0])
    w, h = sheet_rgba.size
    if len(spans) != expected_count:
        step = w / expected_count
        spans = [(round(i * step), round((i + 1) * step)) for i in range(expected_count)]
    return [_keep_main_component(sheet_rgba.crop((max(0, x0 - 6), 0, min(w, x1 + 6), h))) for x0, x1 in spans]


def _animate_designed_expr(base_im: Image.Image, style: str, expr: str, neck_y: int) -> list[Image.Image]:
    pulses = BLUSH_PULSES if expr == "happy" else SURPRISE_PULSES if expr == "surprise" else GLOOM_PULSES
    frames: list[Image.Image] = []
    for i in range(6):
        fr = base_im
        if style == "gaming_headset":
            fr = apply_headset_led_pulse(fr, neck_y, HEADSET_LED_PULSES[i])
        elif style == "focus_glasses":
            fr = apply_glasses_specular_glint(
                fr, neck_y, phase=i / max(1, len(GLASSES_GLINT_STRENGTHS) - 1), strength=GLASSES_GLINT_STRENGTHS[i]
            )
        if expr == "happy":
            fr = apply_happy_blush_pulse(fr, neck_y, pulses[i])
        elif expr == "surprise":
            fr = apply_surprise_pop_pulse(fr, neck_y, pulses[i])
        elif expr == "down":
            fr = apply_down_gloom_pulse(fr, neck_y, pulses[i])
        frames.append(fr)
    return frames


def _find_asset(directory: Path | None, stem: str) -> Path | None:
    if not directory or not directory.is_dir():
        return None
    return next((p for ext in (".png", ".webp", ".jpg", ".jpeg") if (p := directory / f"{stem}{ext}").is_file()), None)


def _load_designed_expr_panels(
    spec: PaperDollSpec,
    style: str,
    exprs: tuple[str, ...],
    head_ref: Image.Image,
    sheets_dir: Path | None,
    skin_dir: Path,
    size: int,
) -> dict[str, Image.Image]:
    sheet4_path = _find_asset(sheets_dir, f"{spec.skin_id}_{style}_sheet4")
    if sheet4_path is not None:
        clean_sheet = remove_chroma_bg(load_rgba(sheet4_path, size=0), chroma=spec.chroma_default)
        panels = slice_expression_sheet(clean_sheet, len(exprs) + 1)
        return {
            key: align_designed_head(panel, head_ref, spec.neck_y, spec.outer_lift, size, spec.has_long_hair)
            for key, panel in zip(("base", *exprs), panels, strict=True)
        }
    sheet_path = _find_asset(sheets_dir, f"{spec.skin_id}_{style}_sheet")
    if sheet_path is not None:
        clean_sheet = remove_chroma_bg(load_rgba(sheet_path, size=0), chroma=spec.chroma_default)
        panels = slice_expression_sheet(clean_sheet, len(exprs))
        return {
            expr: align_designed_head(panel, head_ref, spec.neck_y, spec.outer_lift, size, spec.has_long_hair)
            for expr, panel in zip(exprs, panels, strict=True)
        }
    out: dict[str, Image.Image] = {}
    for expr in exprs:
        single = _find_asset(sheets_dir, f"{spec.skin_id}_{style}_{expr}")
        if single is not None:
            clean = _keep_main_component(remove_chroma_bg(load_rgba(single, size=0), chroma=spec.chroma_default))
            out[expr] = align_designed_head(clean, head_ref, spec.neck_y, spec.outer_lift, size, spec.has_long_hair)
        elif (existing := skin_dir / "heads" / f"{style}_{expr}.webp").is_file():
            out[expr] = load_rgba(existing, size=size, frame_idx=0)
        else:
            raise FileNotFoundError(f"Falta hoja o cabeza {spec.skin_id}/{style}_{expr}")
    return out


def build_head_exprs_for_skin(
    spec: PaperDollSpec,
    pack_frames: list[Image.Image],
    sheets_dir: Path | None,
    skins_dir: Path = SKINS_DIR,
    size: int = 320,
    include_accessories: bool = True,
) -> dict[Path, tuple[float, int]]:
    """Compila las cabezas expresivas Fase B de un personaje."""
    skin_dir = skins_dir / spec.skin_id
    report: dict[Path, tuple[float, int]] = {}
    cache: dict[int, Image.Image] = {}
    seed_xy = (160, max(45, spec.neck_y - 62))
    full_0, _, _ = _align_pack_frame_to_neck(pack_frames[0], spec)
    head_ref = _keep_main_component(split_body_and_head(full_0, neck_y=spec.neck_y, outer_lift=spec.outer_lift)[1], seed_xy)

    def _pack_head(idx: int) -> Image.Image:
        if idx not in cache:
            full_i, _, _ = _align_pack_frame_to_neck(pack_frames[idx], spec)
            hd = _keep_main_component(split_body_and_head(full_i, neck_y=spec.neck_y, outer_lift=spec.outer_lift)[1], seed_xy)
            cache[idx] = _trim_to_ref_envelope(_align_head_to_ref_xy(hd, head_ref, spec), head_ref, margin_px=13)
        return cache[idx]

    for expr, seq in DEFAULT_EXPR_FRAMES[spec.skin_id].items():
        pulses = BLUSH_PULSES if expr == "happy" else SURPRISE_PULSES if expr == "surprise" else GLOOM_PULSES
        frames = [
            apply_down_gloom_pulse(_pack_head(idx), spec.neck_y, pulse)
            if expr == "down"
            else apply_happy_blush_pulse(_pack_head(idx), spec.neck_y, pulse * 0.55)
            if expr == "happy"
            else _pack_head(idx)
            for idx, pulse in zip(seq, pulses, strict=True)
        ]
        dst = skin_dir / "heads" / f"default_{expr}.webp"
        report[dst] = save_animated_webp(frames, dst, "head", EXPR_DURATION_MS[expr])

    if not include_accessories:
        return report

    if spec.skin_id == "hana":
        for expr, seq in DEFAULT_EXPR_FRAMES["hana"].items():
            frames = [
                apply_headset_led_pulse(
                    apply_down_gloom_pulse(_pack_head(idx), spec.neck_y, GLOOM_PULSES[i]) if expr == "down" else _pack_head(idx),
                    spec.neck_y,
                    HEADSET_LED_PULSES[i],
                )
                for i, idx in enumerate(seq)
            ]
            dst = skin_dir / "heads" / f"gaming_headset_{expr}.webp"
            report[dst] = save_animated_webp(frames, dst, "head", EXPR_DURATION_MS[expr])
    else:
        for expr, base_im in _load_designed_expr_panels(spec, "gaming_headset", HEADSET_EXPRS, head_ref, sheets_dir, skin_dir, size).items():
            if expr == "base":
                dst = skin_dir / "heads" / "gaming_headset.webp"
                frames = [apply_headset_led_pulse(base_im, spec.neck_y, p) for p in HEADSET_LED_PULSES]
                report[dst] = save_animated_webp(frames, dst, "head", 220)
            else:
                dst = skin_dir / "heads" / f"gaming_headset_{expr}.webp"
                report[dst] = save_animated_webp(_animate_designed_expr(base_im, "gaming_headset", expr, spec.neck_y), dst, "head", EXPR_DURATION_MS[expr])

    for expr, base_im in _load_designed_expr_panels(spec, "focus_glasses", GLASSES_EXPRS, head_ref, sheets_dir, skin_dir, size).items():
        dst = skin_dir / "heads" / f"focus_glasses_{expr}.webp"
        report[dst] = save_animated_webp(_animate_designed_expr(base_im, "focus_glasses", expr, spec.neck_y), dst, "head", EXPR_DURATION_MS[expr])
    return report


def _compose_doll(skin_dir: Path, body_rel: str, head_name: str, size: int = 320) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if (hb := skin_dir / "parts" / "hair_back.webp").is_file():
        canvas.alpha_composite(load_rgba(hb, size=size, frame_idx=0))
    canvas.alpha_composite(load_rgba(skin_dir / body_rel, size=size, frame_idx=0))
    canvas.alpha_composite(load_rgba(skin_dir / "heads" / f"{head_name}.webp", size=size, frame_idx=0))
    return canvas


def render_preview_sheets(preview_dir: Path, skins_dir: Path = SKINS_DIR) -> list[Path]:
    """Genera hojas de contacto PNG limpias para validación visual de arquetipos Fase B."""
    preview_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    configs = (
        ("fase_b_arquetipos_default.png", "bodies/standing.webp", ("default", "default_happy", "default_surprise", "default_down"), ("Base (neutral)", "Happy", "Surprise", "Down")),
        ("fase_b_arquetipos_headset.png", "bodies/seated_sofa_pad.webp", ("gaming_headset", "gaming_headset_happy", "gaming_headset_surprise", "gaming_headset_down"), ("Headset (base)", "Happy", "Surprise", "Down")),
        ("fase_b_arquetipos_glasses.png", "bodies/seated_desk.webp", ("focus_glasses", "focus_glasses_happy", "focus_glasses_down"), ("Lentes (base)", "Happy", "Down")),
    )
    cell_w, cell_h, left_w, top_h = 224, 232, 92, 42
    for fname, body_rel, heads, labels in configs:
        im = Image.new("RGBA", (left_w + len(heads) * cell_w + 16, top_h + len(SKIN_ORDER) * cell_h + 16), (16, 20, 32, 255))
        draw = ImageDraw.Draw(im)
        for c, lbl in enumerate(labels):
            draw.text((left_w + c * cell_w + 54, 14), lbl, fill=(214, 228, 255, 255))
        for r, skin_id in enumerate(SKIN_ORDER):
            y0 = top_h + r * cell_h
            draw.text((16, y0 + 106), skin_id.upper(), fill=(252, 211, 140, 255))
            sdir = skins_dir / skin_id
            for c, hname in enumerate(heads):
                x0 = left_w + c * cell_w
                draw.rounded_rectangle((x0 + 6, y0 + 6, x0 + cell_w - 6, y0 + cell_h - 6), radius=16, fill=(24, 30, 48, 255), outline=(56, 70, 104, 255))
                if (sdir / "heads" / f"{hname}.webp").is_file():
                    crop = _compose_doll(sdir, body_rel, hname, 320).crop((40, 12, 280, 292)).resize((184, 214), Image.Resampling.LANCZOS)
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
    master = Image.new("RGBA", (88 + len(all_heads) * cw + 12, 42 + len(SKIN_ORDER) * ch + 12), (14, 18, 30, 255))
    mdraw = ImageDraw.Draw(master)
    for c, (_, lbl) in enumerate(all_heads):
        mdraw.text((88 + c * cw + 34, 14), lbl, fill=(196, 222, 255, 255))
    for r, skin_id in enumerate(SKIN_ORDER):
        y0 = 42 + r * ch
        mdraw.text((14, y0 + 68), skin_id.upper(), fill=(252, 211, 140, 255))
        sdir = skins_dir / skin_id
        for c, (hname, _) in enumerate(all_heads):
            x0 = 88 + c * cw
            mdraw.rounded_rectangle((x0 + 4, y0 + 4, x0 + cw - 4, y0 + ch - 4), radius=12, fill=(24, 30, 48, 255), outline=(52, 66, 98, 255))
            if (hp := sdir / "heads" / f"{hname}.webp").is_file():
                crop = load_rgba(hp, 320, 0).crop((54, 16, 266, 218)).resize((142, 136), Image.Resampling.LANCZOS)
                master.alpha_composite(crop, (x0 + 7, y0 + 10))
    master_path = preview_dir / "fase_b_40_arquetipos_closeup.png"
    master.convert("RGB").save(master_path, optimize=True)
    saved.append(master_path)
    return saved


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--expr-sheets-dir", type=Path, default=None)
    parser.add_argument("--preview-dir", type=Path, default=None)
    parser.add_argument("--skin", choices=sorted(DOLL_SPECS.keys()), default=None)
    parser.add_argument("--default-only", action="store_true")
    parser.add_argument("--size", type=int, default=320)
    args = parser.parse_args(argv)

    targets = [args.skin] if args.skin else list(SKIN_ORDER)
    total: dict[Path, tuple[float, int]] = {}
    for skin_id in targets:
        spec = DOLL_SPECS[skin_id]
        pack_folder, _ = CHARACTER_PACKS[skin_id]
        print(f"[chibi_head_exprs] Compilando {skin_id}...", flush=True)
        pack_frames = load_character_frames(ASSETS_DIR / pack_folder, target_size=args.size)
        out = build_head_exprs_for_skin(spec, pack_frames, args.expr_sheets_dir, SKINS_DIR, args.size, not args.default_only)
        print(f"[chibi_head_exprs] {skin_id}: {len(out)} WebP ({sum(kb for kb, _ in out.values()):.1f} KB)", flush=True)
        total.update(out)
    print(f"[chibi_head_exprs] Total: {len(total)} WebP ({sum(kb for kb, _ in total.values()):.1f} KB)")
    if args.preview_dir:
        sheets = render_preview_sheets(args.preview_dir, skins_dir=SKINS_DIR)
        print(f"[chibi_head_exprs] Previews guardados: {[p.name for p in sheets]}")


if __name__ == "__main__":
    main()
