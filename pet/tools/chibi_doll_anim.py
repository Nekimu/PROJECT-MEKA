"""Generador de fotogramas WebP Paper-Doll v2.1 (Opción A: cabezas/melena animadas, cuerpos sentados anclados).

Reutiliza los paquetes de 12 fotogramas en `assets/`, las cabezas diseñadas en `--heads-dir`
y las utilidades anatómicas de `chibi_scenes.py`:
- Cabezas (`heads/*.webp`): WebP animado de 6 fotogramas (parpadeo, pulso LED, destello de lentes, sueño)
  con el mentón anclado exactamente en `(160, neck_y)` y el movimiento geométrico sincronizado por CSS GPU.
- Melena trasera (`parts/hair_back.webp`, hana/marin): WebP animado de 6 fotogramas con solape superior
  fijo detrás de la cabeza y leve vaivén solo en las puntas inferiores (cero costura).
- Cuerpo de pie (`bodies/standing.webp`): WebP animado de 6 fotogramas con cuello bloqueado en `(160, neck_y)`.
- Cuerpos sentados/descanso (`seated_desk`, `seated_sofa_pad`, `outfits/pijama`): WebP estático (1 frame)
  sólidamente anclado al escritorio/sofá/cama para eliminar cualquier desfase de cuello y reducir peso/VRAM.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

try:
    from pet.tools.chibi_scenes import (
        DOLL_SPECS,
        SKINS_DIR,
        PaperDollSpec,
        align_designed_head,
        build_fullbody_pijama,
        extract_long_hair_back,
        load_rgba,
        measure_neck_x,
        normalize_kiriko_sofa_pose,
        remove_chroma_bg,
        shift_image,
        split_body_and_head,
    )
    from pet.tools.chibi_studio import ASSETS_DIR, CHARACTER_PACKS, load_character_frames
except ImportError:
    from chibi_scenes import (
        DOLL_SPECS,
        SKINS_DIR,
        PaperDollSpec,
        align_designed_head,
        build_fullbody_pijama,
        extract_long_hair_back,
        load_rgba,
        measure_neck_x,
        normalize_kiriko_sofa_pose,
        remove_chroma_bg,
        shift_image,
        split_body_and_head,
    )
    from chibi_studio import ASSETS_DIR, CHARACTER_PACKS, load_character_frames

DOLL_BUDGET_KB = {"head": 80.0, "body": 65.0, "outfit": 65.0, "hair_back": 30.0}

# Secuencias de 6 fotogramas sin deriva lateral del cuello (expresión/parpadeo puro)
HEAD_IDLE_FRAMES = (0, 0, 0, 2, 11, 0)
BODY_STAND_FRAMES = (0, 0, 11, 11, 0, 0)
HEAD_SLEEP_FRAMES = (2, 2, 10, 10, 2, 2)
HANA_HEADSET_FRAMES = (0, 9, 0, 10, 9, 0)
HEADSET_LED_PULSES = (0.0, 0.45, 1.0, 0.65, 1.0, 0.25)
GLASSES_GLINT_STRENGTHS = (0.0, 0.25, 0.75, 1.0, 0.55, 0.0)
HAIR_TIP_SWAY_PX = (0.0, 0.7, 1.3, 0.5, -0.8, -1.1)


def _atomic_replace(tmp: Path, path: Path) -> None:
    for attempt in range(6):
        try:
            tmp.replace(path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.18)


def save_static_webp(
    im: Image.Image, path: Path, category: str, quality: int = 86
) -> tuple[float, int]:
    """Guarda WebP estático (1 frame) de forma atómica validando presupuesto."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.webp")
    budget = DOLL_BUDGET_KB[category]
    try:
        im.save(tmp, format="WEBP", quality=quality, method=6, minimize_size=True)
        kb = tmp.stat().st_size / 1024.0
        if kb > budget:
            raise ValueError(
                f"{path.name} supera presupuesto {category}: {kb:.1f} KB > {budget:.1f} KB"
            )
        _atomic_replace(tmp, path)
        return kb, 1
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)


def save_animated_webp(
    frames: list[Image.Image], path: Path, category: str, duration_ms: int
) -> tuple[float, int]:
    """Guarda WebP animado multi-frame de forma atómica ajustando calidad al presupuesto."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.webp")
    budget = DOLL_BUDGET_KB[category]
    last_kb = 0.0
    try:
        for q in (84, 76, 68, 60):
            frames[0].save(
                tmp,
                format="WEBP",
                save_all=True,
                append_images=frames[1:],
                duration=duration_ms,
                loop=0,
                quality=q,
                method=4,
                minimize_size=True,
            )
            last_kb = tmp.stat().st_size / 1024.0
            if last_kb <= budget:
                _atomic_replace(tmp, path)
                return last_kb, len(frames)
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
    raise ValueError(
        f"{path.name} supera presupuesto {category}: {last_kb:.1f} KB > {budget:.1f} KB"
    )


def apply_headset_led_pulse(head_im: Image.Image, neck_y: int, strength: float) -> Image.Image:
    """Ilumina sutilmente los acentos LED laterales de los auriculares gaming."""
    if strength <= 0.01:
        return head_im.copy()
    arr = np.asarray(head_im, dtype=np.float32).copy()
    h, w, _ = arr.shape
    yy, xx = np.mgrid[0:h, 0:w]
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    ear_zone = (np.abs(xx - 160) >= 38) & (yy >= neck_y - 98) & (yy <= neck_y - 18)
    led_mask = ear_zone & (a > 120) & (luma > 95) & ((chroma > 45) | ((b > r + 20) & (g > 110)))
    if not np.any(led_mask):
        return head_im.copy()

    glow = Image.fromarray(np.where(led_mask, 255, 0).astype(np.uint8), mode="L")
    soft = np.asarray(glow.filter(ImageFilter.GaussianBlur(radius=1.6)), dtype=np.float32) / 255.0
    factor = soft * (0.28 * strength)
    inside = (a > 40) & (factor > 0.01)
    arr[inside, 0] = np.clip(arr[inside, 0] + 95.0 * factor[inside], 0, 255)
    arr[inside, 1] = np.clip(arr[inside, 1] + 150.0 * factor[inside], 0, 255)
    arr[inside, 2] = np.clip(arr[inside, 2] + 220.0 * factor[inside], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def apply_glasses_specular_glint(
    head_im: Image.Image, neck_y: int, phase: float, strength: float
) -> Image.Image:
    """Añade un destello diagonal sutil acotado dentro de la zona de lentes."""
    if strength <= 0.01:
        return head_im.copy()
    arr = np.asarray(head_im, dtype=np.float32).copy()
    h, w, _ = arr.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    cx = 122.0 + phase * 76.0
    cy = float(neck_y - 54)
    lens_band = (np.abs(xx - 160.0) <= 36.0) & (np.abs(yy - cy) <= 13.0)
    diag = np.abs((xx - cx) + (yy - cy) * 0.65)
    glint = np.clip(1.0 - diag / 7.5, 0.0, 1.0) ** 2
    mask = lens_band & (arr[:, :, 3] > 140) & (glint > 0.02)
    if not np.any(mask):
        return head_im.copy()

    boost = glint[mask] * (0.22 * strength)
    arr[mask, 0] = np.clip(arr[mask, 0] + (220.0 - arr[mask, 0]) * boost, 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] + (245.0 - arr[mask, 1]) * boost, 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] + (255.0 - arr[mask, 2]) * boost, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode="RGBA")


def sway_hair_tips(hair_im: Image.Image, neck_y: int, shift_px: float) -> Image.Image:
    """Ondula sutilmente solo las puntas inferiores del cabello; ancla al 100% la zona del cuello."""
    if abs(shift_px) < 0.05:
        return hair_im.copy()
    arr = np.asarray(hair_im, dtype=np.float32)
    h, w, _ = arr.shape
    out = arr.copy()
    start_sway = neck_y + 18
    for y in range(start_sway, h):
        t = min(1.0, (y - start_sway) / 48.0)
        dx = shift_px * (t * t * (3.0 - 2.0 * t))
        if abs(dx) < 0.05:
            continue
        x_src = np.clip(np.arange(w, dtype=np.float32) - dx, 0.0, float(w - 1))
        x0 = np.floor(x_src).astype(np.int32)
        x1 = np.minimum(x0 + 1, w - 1)
        frac = (x_src - x0)[:, None]
        out[y] = arr[y, x0] * (1.0 - frac) + arr[y, x1] * frac
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGBA")


def _align_pack_frame_to_neck(
    frame: Image.Image, spec: PaperDollSpec
) -> tuple[Image.Image, Image.Image, Image.Image | None]:
    """Centra un fotograma del pack sobre `x=160` y devuelve `(full_centered, front_clean, hair_back)`."""
    shifted = shift_image(frame, 0, spec.shift_y)
    probe = (
        extract_long_hair_back(shifted, spec.hair_start_y, spec.skin_id)[1]
        if spec.has_long_hair
        else shifted
    )
    dx = 160 - measure_neck_x(probe, spec.neck_y)
    centered = shift_image(shifted, dx, 0)
    if spec.has_long_hair:
        hb, front = extract_long_hair_back(centered, spec.hair_start_y, spec.skin_id)
        return centered, front, hb
    return centered, centered, None


def _align_head_to_ref(head_im: Image.Image, ref_head: Image.Image) -> Image.Image:
    """Ajusta el centro X de una cabeza de expresión del pack al centro de `ref_head`."""
    h_arr, r_arr = np.asarray(head_im), np.asarray(ref_head)
    _, hx = np.where(h_arr[:, :, 3] > 40)
    _, rx = np.where(r_arr[:, :, 3] > 40)
    if len(hx) == 0 or len(rx) == 0:
        return head_im
    dx = round(float(rx.mean()) - float(hx.mean()))
    return shift_image(head_im, int(np.clip(dx, -10, 10)), 0)


def _load_or_build_designed_head(
    spec: PaperDollSpec,
    variant: str,
    head_default: Image.Image,
    heads_dir: Path | None,
    skin_dir: Path,
    size: int,
) -> Image.Image:
    if heads_dir and heads_dir.is_dir():
        for ext in (".png", ".webp", ".jpg", ".jpeg"):
            cand = heads_dir / f"{spec.skin_id}_{variant}{ext}"
            if cand.is_file():
                raw_clean = remove_chroma_bg(load_rgba(cand, size=0), chroma=spec.chroma_default)
                return align_designed_head(
                    raw_clean, head_default, spec.neck_y, spec.outer_lift, size, spec.has_long_hair
                )
    existing = skin_dir / "heads" / f"{variant}.webp"
    if existing.is_file():
        return load_rgba(existing, size=size, frame_idx=0)
    raise FileNotFoundError(f"Falta fuente de cabeza {spec.skin_id}/{variant}")


def build_animated_doll_for_skin(
    spec: PaperDollSpec,
    pack_frames: list[Image.Image],
    clean_dir: Path,
    heads_dir: Path | None,
    skins_dir: Path,
    size: int = 320,
) -> dict[Path, tuple[float, int]]:
    """Genera las piezas Paper-Doll v2.1 (Opción A) de `spec.skin_id` en `skins_dir`."""
    skin_dir = skins_dir / spec.skin_id
    report: dict[Path, tuple[float, int]] = {}

    cache: dict[int, tuple[Image.Image, Image.Image, Image.Image | None]] = {}

    def _get(idx: int) -> tuple[Image.Image, Image.Image, Image.Image | None]:
        if idx not in cache:
            cache[idx] = _align_pack_frame_to_neck(pack_frames[idx], spec)
        return cache[idx]

    full_0, front_0, hb_0 = _get(0)
    body_base, _ = split_body_and_head(front_0, neck_y=spec.neck_y, outer_lift=spec.outer_lift)
    _, head_ref = split_body_and_head(full_0, neck_y=spec.neck_y, outer_lift=spec.outer_lift)

    # 1. Cabeza default (6f: parpadeo natural + micro-expresión, mentón fijo en neckPivot)
    heads_default = [
        _align_head_to_ref(
            split_body_and_head(_get(idx)[0], neck_y=spec.neck_y, outer_lift=spec.outer_lift)[1],
            head_ref,
        )
        for idx in HEAD_IDLE_FRAMES
    ]

    # 2. Cuerpo standing (6f, cuello bloqueado en x=160)
    bodies_standing = [
        split_body_and_head(_get(idx)[1], neck_y=spec.neck_y, outer_lift=spec.outer_lift)[0]
        for idx in BODY_STAND_FRAMES
    ]

    # 3. Cuerpos sentados y pijama: ESTÁTICOS (Opción A, anclaje sólido a escritorio/sofá/cama)
    body_desk_static = body_base
    if spec.skin_id == "kiriko" and (clean_dir / "kiriko_pose_sofa.webp").is_file():
        sofa_norm = normalize_kiriko_sofa_pose(
            load_rgba(clean_dir / "kiriko_pose_sofa.webp", size=size), full_0
        )
        sofa_norm = shift_image(sofa_norm, 160 - measure_neck_x(sofa_norm, spec.neck_y), 0)
        body_sofa_static, _ = split_body_and_head(
            sofa_norm, neck_y=spec.neck_y, outer_lift=spec.outer_lift
        )
    else:
        body_sofa_static = body_base
    pijama_static = build_fullbody_pijama(body_base, spec.skin_id)

    # 4. Melena trasera animada (6f: anclada arriba tras cabeza, puntas con brisa suave)
    if spec.has_long_hair and hb_0 is not None:
        hair_frames = [sway_hair_tips(hb_0, spec.neck_y, dx) for dx in HAIR_TIP_SWAY_PX]
        report[skin_dir / "parts" / "hair_back.webp"] = save_animated_webp(
            hair_frames, skin_dir / "parts" / "hair_back.webp", "hair_back", 260
        )

    # 5. Cabeza gaming_headset (6f: pulso LED en auriculares; Hana usa sus auriculares nativos)
    if spec.skin_id == "hana":
        heads_headset = [
            apply_headset_led_pulse(
                _align_head_to_ref(
                    split_body_and_head(
                        _get(idx)[0], neck_y=spec.neck_y, outer_lift=spec.outer_lift
                    )[1],
                    head_ref,
                ),
                spec.neck_y,
                pulse,
            )
            for idx, pulse in zip(HANA_HEADSET_FRAMES, HEADSET_LED_PULSES, strict=True)
        ]
    else:
        base_hs = _load_or_build_designed_head(
            spec, "gaming_headset", head_ref, heads_dir, skin_dir, size
        )
        heads_headset = [
            apply_headset_led_pulse(base_hs, spec.neck_y, pulse) for pulse in HEADSET_LED_PULSES
        ]

    # 6. Cabeza focus_glasses (6f: destello especular diagonal en lentes)
    base_gl = _load_or_build_designed_head(
        spec, "focus_glasses", head_ref, heads_dir, skin_dir, size
    )
    heads_glasses = [
        apply_glasses_specular_glint(
            base_gl,
            spec.neck_y,
            phase=i / max(1, len(GLASSES_GLINT_STRENGTHS) - 1),
            strength=strength,
        )
        for i, strength in enumerate(GLASSES_GLINT_STRENGTHS)
    ]

    # 7. Cabeza sleep_cozy (6f: ojos cerrados relajados, mentón fijo en neckPivot)
    heads_sleep = [
        _align_head_to_ref(
            split_body_and_head(_get(idx)[0], neck_y=spec.neck_y, outer_lift=spec.outer_lift)[1],
            head_ref,
        )
        for idx in HEAD_SLEEP_FRAMES
    ]

    animated_plan = (
        (skin_dir / "heads" / "default.webp", heads_default, "head", 320),
        (skin_dir / "heads" / "gaming_headset.webp", heads_headset, "head", 220),
        (skin_dir / "heads" / "focus_glasses.webp", heads_glasses, "head", 280),
        (skin_dir / "heads" / "sleep_cozy.webp", heads_sleep, "head", 360),
        (skin_dir / "bodies" / "standing.webp", bodies_standing, "body", 320),
    )
    for dst, frs, cat, dur in animated_plan:
        report[dst] = save_animated_webp(frs, dst, cat, dur)

    static_plan = (
        (skin_dir / "bodies" / "seated_desk.webp", body_desk_static, "body"),
        (skin_dir / "bodies" / "seated_sofa_pad.webp", body_sofa_static, "body"),
        (skin_dir / "outfits" / "pijama.webp", pijama_static, "outfit"),
    )
    for dst, im, cat in static_plan:
        report[dst] = save_static_webp(im, dst, cat)
    return report


def compile_all_animated_dolls(
    clean_dir: Path,
    heads_dir: Path | None = None,
    size: int = 320,
    assets_dir: Path = ASSETS_DIR,
    skins_dir: Path = SKINS_DIR,
    skin_filter: str | None = None,
) -> dict[Path, tuple[float, int]]:
    """Compila las piezas Paper-Doll v2.1 (Opción A) para los 5 personajes (o uno solo)."""
    targets = [skin_filter] if skin_filter else list(DOLL_SPECS.keys())
    total: dict[Path, tuple[float, int]] = {}
    for skin_id in targets:
        spec = DOLL_SPECS[skin_id]
        pack_folder, _ = CHARACTER_PACKS[skin_id]
        print(f"[chibi_doll_anim] Procesando {skin_id}...", flush=True)
        pack_frames = load_character_frames(assets_dir / pack_folder, target_size=size)
        skin_out = build_animated_doll_for_skin(
            spec, pack_frames, clean_dir, heads_dir, skins_dir, size
        )
        print(
            f"[chibi_doll_anim] {skin_id}: {len(skin_out)} WebP "
            f"({sum(k for k, _ in skin_out.values()):.1f} KB)",
            flush=True,
        )
        total.update(skin_out)
    return total


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--clean-dir", type=Path, required=True)
    parser.add_argument("--heads-dir", type=Path, default=None)
    parser.add_argument("--skin", choices=sorted(DOLL_SPECS.keys()), default=None)
    parser.add_argument("--size", type=int, default=320)
    args = parser.parse_args(argv)

    out = compile_all_animated_dolls(
        clean_dir=args.clean_dir,
        heads_dir=args.heads_dir,
        size=args.size,
        skin_filter=args.skin,
    )
    total_kb = sum(kb for kb, _ in out.values())
    print(f"[chibi_doll_anim] {len(out)} WebP generados ({total_kb:.1f} KB total)")


if __name__ == "__main__":
    main()
