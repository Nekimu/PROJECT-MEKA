"""Estudio de procesamiento de avatares Chibi HD animados para MEKA.

Procesa los paquetes de 12 fotogramas PNG (512x512) en `assets/`:
- Limpia el canal alfa y recorta el borde blanco/gris tipo die-cut sticker mediante
  detección cromática e inundación conectada al borde (`ImageDraw.floodfill`),
  preservando los detalles blancos internos y los accesorios flotantes (corazones, destellos).
- Suaviza el contorno alfa con anti-aliasing Gaussiano y descontamina el halo blanco.
- Realza la nitidez del trazo anime con `UnsharpMask` y reescalado `LANCZOS`.
- Genera los 26 estados WebP animados (`idle`, `standby`, `greet`, `happy`, `love`,
  `surprise`, `sad`, `sigh`, `working`, `thinking`, `sleeping`, `eating`, `eating2`,
  `error`, `celebrate`, `dance`, `excited`, `shy`, `chill`, `curious`, `proud`,
  `yawn`, `charging`, `gaming`, `focus`, `dizzy`) en `pet/web/skins/<id>/`.

Uso:
    python pet/tools/chibi_studio.py [--size 320] [--skin hana]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

try:
    from pet.tools.chibi_specs import CHARACTER_PACKS, STATE_SPECS, FrameStep, StateSpec
except ImportError:  # Ejecución directa: `python pet/tools/chibi_studio.py`
    from chibi_specs import CHARACTER_PACKS, STATE_SPECS, FrameStep, StateSpec

ROOT = Path(__file__).resolve().parent.parent.parent
ASSETS_DIR = ROOT / "assets"
SKINS_DIR = ROOT / "pet" / "web" / "skins"

__all__ = [
    "ASSETS_DIR",
    "CHARACTER_PACKS",
    "ROOT",
    "SKINS_DIR",
    "STATE_SPECS",
    "FrameStep",
    "StateSpec",
    "build_character_skin",
    "load_character_frames",
    "main",
    "refine_chibi_frame",
    "transform_frame",
]


def refine_chibi_frame(im: Image.Image, target_size: int = 320) -> Image.Image:
    """Limpia el borde die-cut blanco/gris, suaviza el contorno alfa y realza nitidez RGB."""
    rgba = im.convert("RGBA")
    arr = np.asarray(rgba, dtype=np.float32)
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3]

    chroma = np.max(rgb, axis=2) - np.min(rgb, axis=2)
    luma = np.min(rgb, axis=2)

    # 1. Candidatos a fondo transparente o margen die-cut acromático (blanco/gris de corte)
    candidate = (alpha < 48.0) | ((chroma < 22.0) & (luma > 90.0))
    cand_img = Image.fromarray(np.where(candidate, 255, 0).astype(np.uint8), mode="L")
    padded = Image.new("L", (cand_img.width + 2, cand_img.height + 2), 255)
    padded.paste(cand_img, (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    bg_mask = np.asarray(padded)[1:-1, 1:-1] == 128

    # 2. Erosión morfológica de 1px + anti-aliasing Gaussiano para eliminar el borde blanco
    fg_mask = (~bg_mask).astype(np.uint8) * 255
    fg_img = Image.fromarray(fg_mask, mode="L")
    eroded = fg_img.filter(ImageFilter.MinFilter(3))
    blurred = eroded.filter(ImageFilter.GaussianBlur(radius=0.65))
    smooth_a = np.asarray(blurred, dtype=np.float32) / 255.0
    smooth_a = np.where(smooth_a < 0.08, 0.0, np.clip(smooth_a * 1.15, 0.0, 1.0))

    # 3. Descontaminación de halo blanco en el borde semitransparente
    clean_rgb = rgb.copy()
    edge = (smooth_a > 0.0) & (smooth_a < 0.95)
    alpha_edge = np.maximum(smooth_a[edge][:, None], 0.25)
    clean_rgb[edge] = np.clip(
        (clean_rgb[edge] - (1.0 - alpha_edge) * 255.0) / alpha_edge,
        0.0,
        255.0,
    )

    # 4. Realce de nitidez sobre trazos anime (UnsharpMask)
    rgb_img = Image.fromarray(clean_rgb.astype(np.uint8), mode="RGB")
    sharpened_rgb = rgb_img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=115, threshold=3))

    out = np.dstack(
        [np.asarray(sharpened_rgb, dtype=np.uint8), (smooth_a * 255.0).astype(np.uint8)]
    )
    out[smooth_a == 0.0] = (0, 0, 0, 0)
    result = Image.fromarray(out, mode="RGBA")

    if target_size != result.width or target_size != result.height:
        result = result.resize((target_size, target_size), resample=Image.Resampling.LANCZOS)
    return result


def transform_frame(frame: Image.Image, step: FrameStep) -> Image.Image:
    """Aplica micro-rotación y traslación sub-píxel manteniendo el lienzo transparente."""
    work = frame
    if abs(step.angle) > 0.01:
        work = work.rotate(
            step.angle,
            resample=Image.Resampling.BICUBIC,
            expand=False,
            fillcolor=(0, 0, 0, 0),
        )
    if step.dx == 0 and step.dy == 0:
        return work
    canvas = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    canvas.alpha_composite(work, (step.dx, step.dy))
    return canvas


def _rel_display(path: Path) -> str:
    try:
        return path.relative_to(ROOT).as_posix()
    except ValueError:
        return path.name


def load_character_frames(pack_dir: Path, target_size: int = 320) -> list[Image.Image]:
    """Lee y refina los 12 fotogramas PNG de un paquete Chibi."""
    frames_dir = pack_dir / "Frames_PNG_512x512"
    if not frames_dir.is_dir():
        raise FileNotFoundError(
            f"No existe el directorio de fotogramas: {_rel_display(frames_dir)}"
        )

    frames: list[Image.Image] = []
    for idx in range(1, 13):
        frame_path = frames_dir / f"frame_{idx:02d}.png"
        if not frame_path.is_file():
            raise FileNotFoundError(f"Falta el fotograma requerido: {_rel_display(frame_path)}")
        with Image.open(frame_path) as raw:
            frames.append(refine_chibi_frame(raw, target_size=target_size))
    return frames


def build_character_skin(
    skin_id: str,
    pack_folder: str,
    target_size: int = 320,
    assets_dir: Path = ASSETS_DIR,
    skins_dir: Path = SKINS_DIR,
) -> dict[str, Path]:
    """Genera los 26 archivos WebP animados para `skin_id` en `pet/web/skins/<skin_id>/`."""
    pack_dir = assets_dir / pack_folder
    base_frames = load_character_frames(pack_dir, target_size=target_size)
    out_dir = skins_dir / skin_id
    out_dir.mkdir(parents=True, exist_ok=True)

    generated: dict[str, Path] = {}
    for state_name, spec in STATE_SPECS.items():
        seq = [transform_frame(base_frames[step.index], step) for step in spec.steps]
        dst = out_dir / f"{state_name}.webp"
        seq[0].save(
            dst,
            format="WEBP",
            save_all=True,
            append_images=seq[1:],
            duration=spec.duration,
            loop=0,
            quality=90,
            method=4,
            minimize_size=True,
        )
        generated[state_name] = dst
    return generated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--skin",
        choices=sorted(CHARACTER_PACKS.keys()),
        help="Procesar solo un personaje específico (por defecto procesa los 5)",
    )
    parser.add_argument(
        "--size",
        type=int,
        default=320,
        help="Resolución cuadrada de salida en píxeles (por defecto 320)",
    )
    parser.add_argument(
        "--scenes",
        action="store_true",
        help="Compila escenas compartidas y piezas Paper-Doll v2.1 junto con --from-dir",
    )
    parser.add_argument(
        "--from-dir",
        type=Path,
        help="Carpeta fuente de props compartidos para --scenes",
    )
    args = parser.parse_args()

    if args.scenes:
        if not args.from_dir:
            parser.error("--scenes requiere --from-dir")
        try:
            from pet.tools.chibi_scenes import compile_scenes_from_clean_dir
        except ImportError:
            from chibi_scenes import compile_scenes_from_clean_dir

        scene_out = compile_scenes_from_clean_dir(args.from_dir, size=args.size)
        print(
            f"[chibi_studio] Paper-Doll v2.1: {len(scene_out)} assets "
            f"({sum(scene_out.values()):.1f} KB total)"
        )
        return

    selected = [args.skin] if args.skin else list(CHARACTER_PACKS.keys())
    for skin_id in selected:
        folder, display_name = CHARACTER_PACKS[skin_id]
        outputs = build_character_skin(skin_id, folder, target_size=args.size)
        total_kb = sum(p.stat().st_size for p in outputs.values()) / 1024.0
        print(
            f"[chibi_studio] {display_name} ({skin_id}): "
            f"{len(outputs)} estados WebP generados ({total_kb:.1f} KB total)"
        )


if __name__ == "__main__":
    main()
