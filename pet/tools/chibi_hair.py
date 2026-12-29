"""Máscaras y separación de la melena trasera (`Layer 1a`) para `chibi_scenes.py`."""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def _max_filter_mask(mask: np.ndarray, size: int) -> np.ndarray:
    im = Image.fromarray(mask.astype(np.uint8) * 255, mode="L").filter(ImageFilter.MaxFilter(size))
    return np.asarray(im) > 128


def _morph_clean(mask: np.ndarray) -> np.ndarray:
    m_im = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), mode="L")
    opened = m_im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    return mask & (np.asarray(opened) > 128)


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
        is_hair = (
            (a > 40) & (~is_ink) & (~is_cloth) & (~is_skin) & (r >= 115) & (r >= b + 20) & (g >= 50)
        )
        is_hair_ink = (a > 24) & (~is_cloth) & (~is_skin) & (r >= b + 12) & (luma < 100)
        max_y, inner_x = 250, 22
    else:
        is_suit_pink = (r > 175) & (b > 105)
        is_skin = (r > 190) & (g > 155)
        is_hair = (
            (a > 40)
            & (~is_ink)
            & (~is_suit_pink)
            & (~is_skin)
            & (r >= b + 12)
            & (r < 165)
            & (g < 120)
            & (b < 110)
        )
        is_hair_ink = is_hair
        max_y, inner_x = 268, 24

    in_flank = (yy >= cut_top) & (yy <= max_y) & (np.abs(xx - 160) >= inner_x)
    body_hair_core = _morph_clean(is_hair & in_flank)
    body_core = (
        (a > 40) & (~is_ink) & (~body_hair_core) & (~(is_hair_ink & in_flank)) & (yy >= cut_top)
    )
    near_hair = _max_filter_mask(body_hair_core, 13)
    near_body = _max_filter_mask(body_core, 5 if skin_id == "marin" else 7)

    erase_mask = (
        body_hair_core
        | (is_hair_ink & in_flank & (~near_body))
        | (near_hair & (~near_body) & (is_ink | (a <= 90)) & (yy >= cut_top))
    )
    clean_front = arr.copy()
    clean_front[erase_mask, 3] = 0.0
    torso_ok = _keep_connected_to_torso(
        (clean_front[:, :, 3] > 24) & (yy >= cut_top), 160, neck_ref + 24
    )
    clean_front[(yy >= cut_top) & (~torso_ok), 3] = 0.0

    upper_hair = _morph_clean(
        is_hair & (yy >= overlap_top) & (yy < cut_top) & (np.abs(xx - 160) >= 18)
    )
    full_hair_core = body_hair_core | upper_hair
    near_full = _max_filter_mask(full_hair_core, 9)
    hb_mask = (
        (full_hair_core | ((is_ink | is_hair_ink) & near_full))
        & (yy >= overlap_top)
        & (yy <= max_y)
    )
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
