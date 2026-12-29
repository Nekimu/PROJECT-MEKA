"""Compilador modular de escenarios compartidos y piezas Paper-Doll v2.1 para MEKA.

Genera e instala sin accesorios flotantes:
- Props compartidos de escenario (`Layer 0 bg` y `Layer 2 fg_*`) en `pet/web/scenes/`.
- Piezas anatómicas (`hair_back`, `bodies/`, `heads/`) y disfraces de cuerpo completo
  (`outfits/pijama.webp`) para los 5 personajes (`kiriko`, `hana`, `2b`, `marin`, `yotsuba`).

Uso:
    python pet/tools/chibi_scenes.py --from-dir <props_limpios> [--heads-dir <heads_raw>]
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent.parent
SKINS_DIR = ROOT / "pet" / "web" / "skins"
SCENES_DIR = ROOT / "pet" / "web" / "scenes"

SIZE_BUDGET_KB: dict[str, float] = {
    "bg": 45.0, "fg": 40.0, "hair_back": 30.0, "body": 65.0, "head": 80.0, "outfit": 65.0,
}


@dataclass(frozen=True)
class SceneSpec:
    """Metadatos de presupuesto y archivos compartidos para un escenario."""

    scene_id: str
    pose: str
    bg_file: str
    fg_files: tuple[str, ...]


@dataclass(frozen=True)
class PaperDollSpec:
    """Configuración anatómica de corte cuello/cabello por personaje en lienzo 320px."""

    skin_id: str
    shift_y: int
    neck_y: int
    outer_lift: int
    has_long_hair: bool = False
    hair_start_y: int = 170
    chroma_default: str = "green"


SCENE_SPECS: tuple[SceneSpec, ...] = (
    SceneSpec("desk_pc", "seated_desk", "bg.webp", ("fg_laptop_code.webp",)),
    SceneSpec("sofa_gaming", "seated_sofa_pad", "bg.webp", ("fg_gamepad.webp", "fg_snack.webp")),
    SceneSpec("bed_sleep", "lying_bed", "bg.webp", ("fg_blanket_sleep.webp",)),
)

DOLL_SPECS: dict[str, PaperDollSpec] = {
    "kiriko": PaperDollSpec("kiriko", 12, 178, 12, False),
    "hana": PaperDollSpec("hana", 12, 196, 10, True, 178),
    "2b": PaperDollSpec("2b", 14, 176, 8, False),
    "marin": PaperDollSpec("marin", 12, 172, 10, True, 168),
    "yotsuba": PaperDollSpec("yotsuba", 12, 195, 8, False, 170, "magenta"),
}


def load_rgba(path: Path, size: int = 320, frame_idx: int = 0) -> Image.Image:
    """Abre un sprite o prop en RGBA redimensionado al lienzo lógico."""
    with Image.open(path) as im:
        try:
            im.seek(frame_idx)
        except EOFError:
            im.seek(0)
        rgba = im.convert("RGBA")
        if size > 0 and rgba.size != (size, size):
            rgba = rgba.resize((size, size), Image.Resampling.LANCZOS)
        return rgba


def shift_image(im: Image.Image, dx: int = 0, dy: int = 0) -> Image.Image:
    """Desplaza una imagen RGBA manteniendo el lienzo del mismo tamaño."""
    if dx == 0 and dy == 0:
        return im.copy()
    canvas = Image.new("RGBA", im.size, (0, 0, 0, 0))
    canvas.alpha_composite(im, (dx, dy))
    return canvas


def split_body_and_head(
    im: Image.Image, neck_y: int = 178, center_x: int = 160, outer_lift: int = 12, overlap_px: int = 4
) -> tuple[Image.Image, Image.Image]:
    """Divide un sprite en `(body_pose, head_variant)` con frontera curva bajo el mentón."""
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cut_y = neck_y - outer_lift * (np.clip((xx - center_x) / 56.0, -1.0, 1.0) ** 2)
    head_arr, body_arr = arr.copy(), arr.copy()
    head_arr[:, :, 3] *= np.clip((cut_y + 2.0 - yy) / 3.0, 0.0, 1.0)
    body_arr[:, :, 3] *= np.clip((yy - (cut_y - overlap_px)) / 3.0, 0.0, 1.0)
    return (
        Image.fromarray(np.clip(body_arr, 0, 255).astype(np.uint8), mode="RGBA"),
        Image.fromarray(np.clip(head_arr, 0, 255).astype(np.uint8), mode="RGBA"),
    )


def _morph_clean(mask: np.ndarray) -> np.ndarray:
    m_im = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), mode="L")
    opened = m_im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    return mask & (np.asarray(opened) > 128)


def measure_neck_x(im: Image.Image, neck_y: int) -> int:
    """Calcula la coordenada X media del cuello/hombros para centrar el sprite en x=160."""
    arr = np.asarray(im)
    band = arr[max(0, neck_y + 2) : min(arr.shape[0], neck_y + 18), 115:205, 3]
    _, xs = np.where(band > 80)
    return round(115 + float(xs.mean())) if len(xs) else 160


def _keep_connected_to_torso(mask: np.ndarray, seed_x: int, seed_y: int) -> np.ndarray:
    h, w = mask.shape
    padded = Image.new("L", (w + 2, h + 2), 0)
    padded.paste(Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), mode="L"), (1, 1))
    sy0, sy1 = max(0, seed_y - 12), min(h, seed_y + 30)
    sx0, sx1 = max(0, seed_x - 16), min(w, seed_x + 16)
    ys, xs = np.where(mask[sy0:sy1, sx0:sx1])
    if len(ys) == 0:
        return mask
    ImageDraw.floodfill(padded, (int(sx0 + xs[0]) + 1, int(sy0 + ys[0]) + 1), 128)
    return np.asarray(padded)[1:-1, 1:-1] == 128


def extract_long_hair_back(
    im: Image.Image, start_y: int = 178, skin_id: str = "hana"
) -> tuple[Image.Image, Image.Image]:
    """Separa melena trasera (`Layer 1a`) con solape superior suave y cuerpo limpio sin residuos."""
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    yy, xx = np.mgrid[0:h, 0:w]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    is_ink = (a > 24) & (luma < 82) & (chroma < 24)

    neck_ref = start_y + (4 if skin_id == "marin" else 18)
    cut_top, overlap_top = neck_ref - 20, neck_ref - 44

    if skin_id == "marin":
        is_cloth = (b > r - 8) | (chroma < 30)
        is_skin = (r > 188) & (g > 148) & (b > 122) & ((r - b) < 68)
        is_hair = (a > 40) & (~is_ink) & (~is_cloth) & (~is_skin) & (r >= 115) & (r >= b + 20) & (g >= 50)
        is_hair_ink = (a > 24) & (~is_cloth) & (~is_skin) & (r >= b + 12) & (luma < 100)
        max_y, inner_x = 250, 22
    else:
        is_suit_pink = (r > 175) & (b > 105)
        is_skin = (r > 190) & (g > 155)
        is_hair = (a > 40) & (~is_ink) & (~is_suit_pink) & (~is_skin) & (r >= b + 12) & (r < 165) & (g < 120) & (b < 110)
        is_hair_ink = is_hair
        max_y, inner_x = 268, 24

    in_flank = (yy >= cut_top) & (yy <= max_y) & (np.abs(xx - 160) >= inner_x)
    body_hair_core = _morph_clean(is_hair & in_flank)
    body_core = (a > 40) & (~is_ink) & (~body_hair_core) & (~(is_hair_ink & in_flank)) & (yy >= cut_top)
    near_hair = _max_filter_mask(body_hair_core, 13)
    near_body = _max_filter_mask(body_core, 5 if skin_id == "marin" else 7)

    erase_mask = body_hair_core | (is_hair_ink & in_flank & (~near_body)) | (near_hair & (~near_body) & (is_ink | (a <= 90)) & (yy >= cut_top))
    clean_front = arr.copy()
    clean_front[erase_mask, 3] = 0.0
    torso_ok = _keep_connected_to_torso((clean_front[:, :, 3] > 24) & (yy >= cut_top), 160, neck_ref + 24)
    clean_front[(yy >= cut_top) & (~torso_ok), 3] = 0.0

    upper_hair = _morph_clean(is_hair & (yy >= overlap_top) & (yy < cut_top) & (np.abs(xx - 160) >= 18))
    full_hair_core = body_hair_core | upper_hair
    near_full = _max_filter_mask(full_hair_core, 9)
    hb_mask = (full_hair_core | ((is_ink | is_hair_ink) & near_full)) & (yy >= overlap_top) & (yy <= max_y)
    # Limpiar motas diminutas aisladas en hair_back (ej. reflejos bajo puntas)
    hb_mask = hb_mask & _max_filter_mask(_morph_clean(full_hair_core), 9)

    hb = np.zeros_like(arr)
    hb[hb_mask] = arr[hb_mask]
    if np.any(full_hair_core):
        shaded = full_hair_core & (yy >= neck_ref - 4) & (yy <= neck_ref + 24)
        med_rgb = np.percentile(arr[shaded if np.any(shaded) else full_hair_core, :3], 30, axis=0)
        for y_row in range(max(overlap_top + 6, neck_ref - 34), min(h, neck_ref + 22)):
            row_xs = np.where(hb_mask[y_row])[0]
            if len(row_xs) >= 2 and int(row_xs.max() - row_xs.min()) > 40:
                lx, rx = int(row_xs.min()), int(row_xs.max())
                gap = hb[y_row, lx : rx + 1, 3] < 200
                hb[y_row, lx : rx + 1, :3][gap] = med_rgb
                hb[y_row, lx : rx + 1, 3][gap] = 255.0

    t = np.clip((yy.astype(np.float32) - float(overlap_top)) / 18.0, 0.0, 1.0)
    hb[:, :, 3] *= t * t * (3.0 - 2.0 * t)
    return (
        Image.fromarray(np.clip(hb, 0, 255).astype(np.uint8), mode="RGBA"),
        Image.fromarray(np.clip(clean_front, 0, 255).astype(np.uint8), mode="RGBA"),
    )


def build_fullbody_pijama(full_body_im: Image.Image, variant: str = "kiriko") -> Image.Image:
    """Recolorea el cuerpo completo (cuello a pies) a pijama pastel reutilizable."""
    arr = np.asarray(full_body_im, dtype=np.float32).copy()
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)

    opaque = a > 60
    ink = luma < 74
    skin = opaque & (~ink) & (r > b + 18) & (g > b + 6) & (luma > 136) & (r - g < 58)
    cloth = opaque & (~ink) & (~skin)

    palettes = {
        "kiriko": ((198, 192, 242), (126, 106, 218)),
        "hana": ((196, 164, 236), (244, 214, 236)),
        "2b": ((184, 178, 226), (132, 128, 178)),
        "marin": ((248, 224, 232), (174, 198, 244)),
        "yotsuba": ((208, 240, 220), (146, 196, 228)),
    }
    primary_rgb, trim_rgb = palettes.get(variant, palettes["kiriko"])
    is_trim = cloth & ((chroma > 38) | (luma < 125))
    is_main = cloth & (~is_trim)

    for mask, rgb_target, norm in ((is_main, primary_rgb, 215.0), (is_trim, trim_rgb, 145.0)):
        if not np.any(mask):
            continue
        sc = np.clip(luma[mask] / norm, 0.50, 1.12)
        arr[mask, 0] = np.clip(rgb_target[0] * sc, 0, 255)
        arr[mask, 1] = np.clip(rgb_target[1] * sc, 0, 255)
        arr[mask, 2] = np.clip(rgb_target[2] * sc, 0, 255)

    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA")
    draw = ImageDraw.Draw(out)
    star_offsets = ((0, -3), (1, -1), (3, 0), (1, 1), (0, 3), (-1, 1), (-3, 0), (-1, -1))
    for sx, sy in ((150, 212), (171, 218), (160, 204)):
        if sx < out.width and sy < out.height and out.getpixel((sx, sy))[3] > 180:
            draw.polygon([(sx + dx, sy + dy) for dx, dy in star_offsets], fill=(253, 224, 71, 230))
    return out


def _max_filter_mask(mask: np.ndarray, size: int) -> np.ndarray:
    im = Image.fromarray(mask.astype(np.uint8) * 255, mode="L").filter(ImageFilter.MaxFilter(size))
    return np.asarray(im) > 128


def feather_prop_edges(im: Image.Image, bottom_px: int = 36, side_px: int = 26) -> Image.Image:
    """Aplica degradado alfa smoothstep en bordes inferior y laterales para evitar cortes rectos."""
    arr = np.asarray(im.convert("RGBA"), dtype=np.float32).copy()
    alpha = arr[:, :, 3]
    ys, xs = np.where(alpha > 20.0)
    if len(ys) == 0:
        return im.convert("RGBA")
    x0, x1, y1 = int(xs.min()), int(xs.max()), int(ys.max())
    yy, xx = np.mgrid[0 : alpha.shape[0], 0 : alpha.shape[1]].astype(np.float32)

    def _s(t: np.ndarray) -> np.ndarray:
        c = np.clip(t, 0.0, 1.0)
        return c * c * (3.0 - 2.0 * c)

    fade = np.ones_like(alpha)
    if bottom_px > 0:
        fade *= _s((float(y1) - yy) / float(bottom_px))
    if side_px > 0:
        fade *= _s((xx - float(x0)) / float(side_px)) * _s((float(x1) - xx) / float(side_px))
    arr[:, :, 3] = alpha * fade
    arr[arr[:, :, 3] < 1.0] = (0.0, 0.0, 0.0, 0.0)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA")


def remove_chroma_bg(im: Image.Image, chroma: str = "green") -> Image.Image:
    """Elimina fondo sólido chroma (#00FF00 o #FF00FF) conectado al borde y su halo."""
    rgba = im.convert("RGBA")
    arr = np.asarray(rgba, dtype=np.int16)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    cand = (a < 48) | (
        ((r > 130) & (b > 130) & ((np.minimum(r, b) - g) > 50))
        if chroma == "magenta"
        else ((g > 130) & ((g - np.maximum(r, b)) > 50))
    )
    padded = Image.new("L", (rgba.width + 2, rgba.height + 2), 255)
    padded.paste(Image.fromarray(np.where(cand, 255, 0).astype(np.uint8), mode="L"), (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    bg_mask = np.asarray(padded)[1:-1, 1:-1] == 128
    enclosed = (
        (r > 210) & (b > 210) & ((np.minimum(r, b) - g) > 165)
        if chroma == "magenta"
        else (g > 210) & ((g - np.maximum(r, b)) > 165)
    )
    if np.any(enclosed):
        bg_mask = bg_mask | (_max_filter_mask(enclosed, 3) & cand)
    eroded = Image.fromarray((~bg_mask).astype(np.uint8) * 255, mode="L").filter(ImageFilter.MinFilter(3))
    smooth_a = np.asarray(eroded.filter(ImageFilter.GaussianBlur(radius=0.7)), dtype=np.float32) / 255.0
    smooth_a = np.where(smooth_a < 0.08, 0.0, np.clip(smooth_a * 1.12, 0.0, 1.0))
    rim = _max_filter_mask(bg_mask, 5) & (~bg_mask)
    clean = np.asarray(rgba, dtype=np.float32).copy()
    if chroma == "magenta":
        clean[rim, 0] = np.minimum(clean[rim, 0], clean[rim, 1] + 6.0)
        clean[rim, 2] = np.minimum(clean[rim, 2], clean[rim, 1] + 6.0)
    else:
        clean[rim, 1] = np.minimum(clean[rim, 1], np.maximum(clean[rim, 0], clean[rim, 2]) + 4.0)
    clean[:, :, 3] = np.where(bg_mask, 0.0, smooth_a * 255.0)
    clean[smooth_a == 0.0] = (0.0, 0.0, 0.0, 0.0)
    return Image.fromarray(np.clip(clean, 0, 255).astype(np.uint8), mode="RGBA")


def align_designed_head(
    gen_rgba: Image.Image,
    ref_head_rgba: Image.Image,
    neck_y: int,
    outer_lift: int,
    size: int = 320,
    trim_lower_hair: bool = False,
) -> Image.Image:
    """Escala y centra una cabeza diseñada al tamaño y mentón exactos de `ref_head_rgba`."""
    g_arr = np.asarray(gen_rgba, dtype=np.float32)
    r_arr = np.asarray(ref_head_rgba)
    gy, gx = np.where(g_arr[:, :, 3] > 40)
    ry, rx = np.where(r_arr[:, :, 3] > 40)
    if len(gy) == 0 or len(ry) == 0:
        return gen_rgba.resize((size, size), Image.Resampling.LANCZOS)

    ref_h = int(ry.max() - ry.min() + 1)
    ref_w = int(rx.max() - rx.min() + 1)
    ref_cx = int((rx.min() + rx.max()) // 2)
    ref_bottom = int(ry.max())

    x0, x1, y0, y1 = int(gx.min()), int(gx.max()), int(gy.min()), int(gy.max())
    crop_arr = g_arr[y0 : y1 + 1, x0 : x1 + 1].copy()
    ch, cw, _ = crop_arr.shape

    if trim_lower_hair:
        cx = cw // 2
        r, g, b, a = crop_arr[:, :, 0], crop_arr[:, :, 1], crop_arr[:, :, 2], crop_arr[:, :, 3]
        yy, xx = np.mgrid[0:ch, 0:cw]
        is_skin = (a > 120) & (r > 195) & (g > 155) & (b > 130) & ((r - b) < 68)
        band = is_skin[:, max(0, cx - int(cw * 0.08)) : min(cw, cx + int(cw * 0.08))]
        skin_ys = np.where(band)[0]
        chin_y = min(ch - 1, int(skin_ys.max()) + max(4, round(ch * 0.022))) if len(skin_ys) else ch - 1
        norm_dx = (xx - cx) / max(1.0, cw * 0.34)
        chin_curve = chin_y - 0.015 * ch * (norm_dx**2)
        under_chin = (yy > chin_curve) & (np.abs(xx - cx) < cw * 0.34) & (~is_skin)
        shaded_back = under_chin & (r < 228) & (g < 162) & (b < 120)
        crop_arr[shaded_back, 3] = 0.0
        if np.any(shaded_back):
            near_cl = _max_filter_mask(shaded_back, 9)
            luma_c = 0.299 * r + 0.587 * g + 0.114 * b
            crop_arr[near_cl & (yy > chin_curve + 4) & (np.abs(xx - cx) < cw * 0.30) & (luma_c < 90), 3] = 0.0
        scale = min(ref_h / max(1.0, float(chin_y)), (ref_w / cw) * 1.04)
        nw, nh = max(1, round(cw * scale)), max(1, round(ch * scale))
        resized = Image.fromarray(crop_arr.astype(np.uint8), "RGBA").resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        canvas.alpha_composite(resized, (ref_cx - nw // 2, ref_bottom - round(chin_y * scale)))
        c_arr = np.asarray(canvas, dtype=np.float32).copy()
        yy_s, xx_s = np.mgrid[0:size, 0:size].astype(np.float32)
        fade_side = np.clip((float(neck_y + 22) - yy_s) / 10.0, 0.0, 1.0)
        fade_center = np.clip((float(neck_y + 2) - yy_s) / 3.0, 0.0, 1.0)
        c_arr[:, :, 3] *= np.where(np.abs(xx_s - float(ref_cx)) < 28.0, fade_center, fade_side)
        return Image.fromarray(np.clip(c_arr, 0, 255).astype(np.uint8), mode="RGBA")

    scale = ref_h / ch
    nw, nh = max(1, round(cw * scale)), max(1, round(ch * scale))
    resized = Image.fromarray(crop_arr.astype(np.uint8), "RGBA").resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(resized, (ref_cx - nw // 2, ref_bottom - nh))
    _, clipped_head = split_body_and_head(canvas, neck_y=neck_y, outer_lift=outer_lift, overlap_px=4)
    return clipped_head


def normalize_kiriko_sofa_pose(sofa_im: Image.Image, ref_work_im: Image.Image) -> Image.Image:
    """Normaliza la escala y altura de cuello de `kiriko_pose_sofa` frente a la referencia."""
    s_arr, r_arr = np.asarray(sofa_im), np.asarray(ref_work_im)
    sy, _ = np.where(s_arr[:186, :, 3] > 40)
    ry, _ = np.where(r_arr[:182, :, 3] > 40)
    scale = float(np.clip(float(ry.max() - ry.min()) / max(1.0, float(sy.max() - sy.min())), 0.88, 1.0))
    nw, nh = round(sofa_im.width * scale), round(sofa_im.height * scale)
    scaled = sofa_im.resize((nw, nh), Image.Resampling.LANCZOS)
    scy, _ = np.where(np.asarray(scaled)[: int(185 * scale), :, 3] > 40)
    canvas = Image.new("RGBA", sofa_im.size, (0, 0, 0, 0))
    canvas.alpha_composite(scaled, ((sofa_im.width - nw) // 2, int(ry.max()) - int(scy.max())))
    return canvas


def save_scene_webp(im: Image.Image, path: Path, category: str, quality: int = 86) -> float:
    """Guarda WebP optimizado y valida el presupuesto de peso por categoría."""
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="WEBP", quality=quality, method=6, minimize_size=True)
    kb = path.stat().st_size / 1024.0
    if kb > SIZE_BUDGET_KB[category]:
        raise ValueError(f"{path.name} supera presupuesto {category}: {kb:.1f} KB > {SIZE_BUDGET_KB[category]:.1f} KB")
    return kb


def _find_head_source(heads_dir: Path | None, skin_id: str, variant: str) -> Path | None:
    if not heads_dir or not heads_dir.is_dir():
        return None
    return next((p for ext in (".png", ".webp", ".jpg", ".jpeg") if (p := heads_dir / f"{skin_id}_{variant}{ext}").is_file()), None)


def _compile_character_parts(
    spec: PaperDollSpec, clean_dir: Path, heads_dir: Path | None, skins_dir: Path, size: int
) -> dict[Path, float]:
    s_dir = skins_dir / spec.skin_id
    idle_s = shift_image(load_rgba(s_dir / "idle.webp", size=size), 0, spec.shift_y)
    sleep_s = shift_image(load_rgba(s_dir / "sleeping.webp", size=size), 0, spec.shift_y)
    probe = extract_long_hair_back(idle_s, spec.hair_start_y, spec.skin_id)[1] if spec.has_long_hair else idle_s
    center_dx = 160 - measure_neck_x(probe, spec.neck_y)
    idle_s, sleep_s = shift_image(idle_s, center_dx, 0), shift_image(sleep_s, center_dx, 0)

    if spec.skin_id == "kiriko" and (clean_dir / "kiriko_pose_sofa.webp").is_file():
        sofa_s = normalize_kiriko_sofa_pose(load_rgba(clean_dir / "kiriko_pose_sofa.webp", size=size), idle_s)
        sofa_s = shift_image(sofa_s, 160 - measure_neck_x(sofa_s, spec.neck_y), 0)
    else:
        sofa_s = idle_s

    hair_back_im: Image.Image | None = None
    if spec.has_long_hair:
        hair_back_im, idle_front = extract_long_hair_back(idle_s, spec.hair_start_y, spec.skin_id)
        sofa_front = idle_front if sofa_s is idle_s else extract_long_hair_back(sofa_s, spec.hair_start_y, spec.skin_id)[1]
    else:
        idle_front, sofa_front = idle_s, sofa_s

    body_stand, _ = split_body_and_head(idle_front, neck_y=spec.neck_y, outer_lift=spec.outer_lift)
    _, head_default = split_body_and_head(idle_s, neck_y=spec.neck_y, outer_lift=spec.outer_lift)
    body_sofa, _ = split_body_and_head(sofa_front, neck_y=spec.neck_y, outer_lift=spec.outer_lift)
    _, head_sleep = split_body_and_head(sleep_s, neck_y=spec.neck_y, outer_lift=spec.outer_lift)

    outputs: dict[Path, tuple[Image.Image, str]] = {
        s_dir / "bodies" / "standing.webp": (body_stand, "body"),
        s_dir / "bodies" / "seated_desk.webp": (body_stand, "body"),
        s_dir / "bodies" / "seated_sofa_pad.webp": (body_sofa, "body"),
        s_dir / "outfits" / "pijama.webp": (build_fullbody_pijama(body_stand, spec.skin_id), "outfit"),
        s_dir / "heads" / "default.webp": (head_default, "head"),
        s_dir / "heads" / "sleep_cozy.webp": (head_sleep, "head"),
    }
    if hair_back_im is not None:
        outputs[s_dir / "parts" / "hair_back.webp"] = (hair_back_im, "hair_back")

    for variant in ("gaming_headset", "focus_glasses"):
        src = _find_head_source(heads_dir, spec.skin_id, variant)
        if src is not None:
            raw_clean = remove_chroma_bg(load_rgba(src, size=0), chroma=spec.chroma_default)
            aligned = align_designed_head(
                raw_clean, head_default, spec.neck_y, spec.outer_lift, size, spec.has_long_hair
            )
            outputs[s_dir / "heads" / f"{variant}.webp"] = (aligned, "head")
        elif variant == "gaming_headset" and spec.skin_id == "hana":
            outputs[s_dir / "heads" / "gaming_headset.webp"] = (head_default, "head")

    for stale in (s_dir / "heads").glob("*.webp"):
        if stale not in outputs:
            stale.unlink()
    return {path: save_scene_webp(im, path, cat, quality=85) for path, (im, cat) in outputs.items()}


def compile_scenes_from_clean_dir(
    clean_dir: Path, size: int = 320, scenes_dir: Path = SCENES_DIR, skins_dir: Path = SKINS_DIR,
    heads_dir: Path | None = None,
) -> dict[Path, float]:
    """Compila e instala props compartidos y piezas Paper-Doll v2.1 en `pet/web/`."""
    report: dict[Path, float] = {}
    resolved_heads = heads_dir or (clean_dir.parent / "heads_raw")
    shared_map = {
        "desk_bg.webp": (scenes_dir / "desk_pc" / "bg.webp", "bg", 36, 0),
        "desk_fg.webp": (scenes_dir / "desk_pc" / "fg_laptop_code.webp", "fg", 38, 30),
        "sofa_bg.webp": (scenes_dir / "sofa_gaming" / "bg.webp", "bg", 36, 14),
        "sofa_fg_gamepad.webp": (scenes_dir / "sofa_gaming" / "fg_gamepad.webp", "fg", 38, 26),
        "sofa_fg_snack.webp": (scenes_dir / "sofa_gaming" / "fg_snack.webp", "fg", 38, 26),
        "bed_bg.webp": (scenes_dir / "bed_sleep" / "bg.webp", "bg", 38, 24),
        "bed_fg.webp": (scenes_dir / "bed_sleep" / "fg_blanket_sleep.webp", "fg", 38, 26),
    }
    for src_name, (dst_path, cat, bot_px, side_px) in shared_map.items():
        feathered = feather_prop_edges(load_rgba(clean_dir / src_name, size=size), bot_px, side_px)
        report[dst_path] = save_scene_webp(feathered, dst_path, cat, quality=86)
    for spec in DOLL_SPECS.values():
        report.update(_compile_character_parts(spec, clean_dir, resolved_heads, skins_dir, size))
    return report


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--from-dir", type=Path, required=True)
    parser.add_argument("--heads-dir", type=Path, default=None)
    parser.add_argument("--size", type=int, default=320)
    args = parser.parse_args(argv)
    out = compile_scenes_from_clean_dir(args.from_dir, size=args.size, heads_dir=args.heads_dir)
    print(f"[chibi_scenes] {len(out)} assets Paper-Doll v2.1 ({sum(out.values()):.1f} KB total)")


if __name__ == "__main__":
    main()
