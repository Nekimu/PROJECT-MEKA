"""Optimizador reproducible de sprites WebP clásicos en pet/web/skins/<skin>/*.webp.

Mantiene resolución 320x320, número exacto de fotogramas y duraciones ANMF,
limpiando ruido alfa invisible (a <= 6 / a >= 250) y validando PSNR visible >= 33 dB.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import struct
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SKINS_DIR = ROOT / "pet" / "web" / "skins"
DEFAULT_HASH_CACHE = Path(__file__).resolve().parent / "sprite_opt_hashes.json"


def sha256_bytes(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def load_hash_cache(cache_path: Path) -> dict[str, dict[str, str]]:
    if not cache_path.is_file():
        return {}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("files"), dict):
            return {"params": str(data.get("params", "")), "files": dict(data["files"])}
    except (OSError, ValueError):
        pass
    return {}


def save_hash_cache(cache_path: Path, params_sig: str, files: dict[str, str]) -> None:
    payload = {"params": params_sig, "files": dict(sorted(files.items()))}
    cache_path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


@dataclass(frozen=True)
class SpriteReport:
    rel: str
    before_bytes: int
    after_bytes: int
    frames: int
    min_psnr: float
    updated: bool
    note: str = ""
    final_sha256: str = ""


def parse_anmf_durations(raw: bytes) -> list[int]:
    pos, durs = 12, []
    while pos + 8 <= len(raw):
        fourcc = raw[pos : pos + 4]
        size = struct.unpack_from("<I", raw, pos + 4)[0]
        payload = raw[pos + 8 : pos + 8 + size]
        if fourcc == b"ANMF" and len(payload) >= 16:
            durs.append(payload[12] | (payload[13] << 8) | (payload[14] << 16))
        pos += 8 + size + (size & 1)
    return durs


_ALPHA_LUT = [0 if i <= 6 else (255 if i >= 250 else i) for i in range(256)]


def clean_alpha_noise(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    r, g, b, a = rgba.split()
    a_clean = a.point(_ALPHA_LUT)
    keep_mask = a_clean.point([0] + [255] * 255)
    zero = Image.new("L", rgba.size, 0)
    r = Image.composite(r, zero, keep_mask)
    g = Image.composite(g, zero, keep_mask)
    b = Image.composite(b, zero, keep_mask)
    return Image.merge("RGBA", (r, g, b, a_clean))


def visible_psnr(ref: Image.Image, cand: Image.Image) -> float:
    """PSNR real sobre lo que ve el ojo (compuesto sobre fondo oscuro y fondo claro)."""
    worst = 99.0
    for bg_color in ((20, 25, 44, 255), (241, 245, 249, 255)):
        bg_a = Image.new("RGBA", ref.size, bg_color)
        bg_b = Image.new("RGBA", ref.size, bg_color)
        ca = Image.alpha_composite(bg_a, ref).convert("RGB")
        cb = Image.alpha_composite(bg_b, cand).convert("RGB")
        h = ImageChops.difference(ca, cb).histogram()
        sq = sum((i % 256) ** 2 * c for i, c in enumerate(h))
        if sq > 0:
            mse = sq / (ref.width * ref.height * 3)
            worst = min(worst, 10.0 * math.log10((255.0**2) / mse))
    return worst


def encode_animated_webp(
    frames: list[Image.Image],
    durations: list[int],
    *,
    quality: int,
    alpha_quality: int,
    method: int,
) -> bytes:
    buf = io.BytesIO()
    if len(frames) == 1:
        frames[0].save(
            buf,
            format="WEBP",
            quality=quality,
            alpha_quality=alpha_quality,
            method=method,
            exact=False,
        )
    else:
        frames[0].save(
            buf,
            format="WEBP",
            save_all=True,
            append_images=frames[1:],
            duration=durations,
            loop=0,
            quality=quality,
            alpha_quality=alpha_quality,
            method=method,
            minimize_size=True,
            exact=False,
        )
    return buf.getvalue()


def measure_sampled_psnr(
    orig_frames: list[Image.Image], encoded: bytes
) -> tuple[float, int, tuple[int, int]]:
    dec = Image.open(io.BytesIO(encoded))
    n_dec = getattr(dec, "n_frames", 1)
    idxs = sorted({0, len(orig_frames) // 2, len(orig_frames) - 1})
    psnrs: list[float] = []
    for idx in idxs:
        dec.seek(min(idx, n_dec - 1))
        psnrs.append(visible_psnr(orig_frames[idx], dec.convert("RGBA")))
    return min(psnrs), n_dec, dec.size


def optimize_one(
    path: Path,
    *,
    quality: int,
    alpha_quality: int,
    method: int,
    min_psnr_floor: float,
    dry_run: bool,
    cached_sha256: str = "",
) -> SpriteReport:
    raw = path.read_bytes()
    rel = path.relative_to(SKINS_DIR).as_posix()
    raw_hash = sha256_bytes(raw)
    if cached_sha256 and raw_hash == cached_sha256:
        return SpriteReport(rel, len(raw), len(raw), 0, 99.0, False, "already-optimized", raw_hash)
    im = Image.open(io.BytesIO(raw))
    n_frames = getattr(im, "n_frames", 1)
    durs = parse_anmf_durations(raw)
    if n_frames > 1 and len(durs) != n_frames:
        durs = [200] * n_frames

    orig_frames: list[Image.Image] = []
    clean_frames: list[Image.Image] = []
    for i in range(n_frames):
        im.seek(i)
        rgba = im.convert("RGBA").copy()
        orig_frames.append(rgba)
        clean_frames.append(clean_alpha_noise(rgba))

    best_bytes = encode_animated_webp(
        clean_frames, durs, quality=quality, alpha_quality=alpha_quality, method=method
    )
    min_psnr, n_dec, dec_size = measure_sampled_psnr(orig_frames, best_bytes)
    if min_psnr < min_psnr_floor:
        best_bytes = encode_animated_webp(
            clean_frames,
            durs,
            quality=min(90, quality + 8),
            alpha_quality=min(92, alpha_quality + 10),
            method=method,
        )
        min_psnr, n_dec, dec_size = measure_sampled_psnr(orig_frames, best_bytes)

    if n_dec != n_frames or dec_size != im.size:
        return SpriteReport(
            rel, len(raw), len(raw), n_frames, min_psnr, False, "mismatch", raw_hash
        )
    if n_frames > 1 and parse_anmf_durations(best_bytes) != durs:
        return SpriteReport(
            rel, len(raw), len(raw), n_frames, min_psnr, False, "duration-drift", raw_hash
        )

    saved_ratio = 1.0 - (len(best_bytes) / len(raw))
    if saved_ratio < 0.05 or min_psnr < min_psnr_floor - 1.5:
        return SpriteReport(
            rel, len(raw), len(raw), n_frames, min_psnr, False, "kept-original", raw_hash
        )

    final_hash = sha256_bytes(best_bytes)
    if not dry_run:
        path.write_bytes(best_bytes)
    return SpriteReport(rel, len(raw), len(best_bytes), n_frames, min_psnr, True, "", final_hash)


def iter_classic_sprites(skins_dir: Path) -> list[Path]:
    return sorted(p for p in skins_dir.glob("*/*.webp") if p.is_file())


def render_qa_sheet(
    samples: list[tuple[str, Image.Image, Image.Image, int, int, float]], out_path: Path
) -> None:
    if not samples:
        return
    tile = 240
    pad = 16
    cols = 2
    rows = len(samples)
    sheet = Image.new(
        "RGBA", (cols * tile + (cols + 1) * pad, rows * (tile + 26) + pad), (18, 22, 38, 255)
    )
    draw = ImageDraw.Draw(sheet)
    for row, (label, before_im, after_im, b_sz, a_sz, psnr) in enumerate(samples):
        y0 = pad + row * (tile + 26)
        for col, (im_frame, caption) in enumerate(
            [
                (before_im, f"ANTES {label} ({b_sz / 1024:.1f} KB)"),
                (
                    after_im,
                    f"DESPUÉS ({a_sz / 1024:.1f} KB · -{100 - (a_sz / b_sz) * 100:.0f}% · {psnr:.1f} dB)",
                ),
            ]
        ):
            x0 = pad + col * (tile + pad)
            card = Image.new("RGBA", (tile, tile), (26, 31, 52, 255))
            card.alpha_composite(im_frame.resize((tile, tile), Image.Resampling.LANCZOS))
            sheet.alpha_composite(card, (x0, y0))
            draw.text((x0 + 4, y0 + tile + 4), caption, fill=(226, 232, 240, 255))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)


def _worker_optimize(task: tuple[Path, int, int, int, float, bool, str]) -> SpriteReport:
    p, quality, alpha_quality, method, psnr_floor, dry_run, cached_sha = task
    return optimize_one(
        p,
        quality=quality,
        alpha_quality=alpha_quality,
        method=method,
        min_psnr_floor=psnr_floor,
        dry_run=dry_run,
        cached_sha256=cached_sha,
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Optimiza sprites WebP clásicos sin pérdida visual perceptible."
    )
    parser.add_argument("--quality", type=int, default=76)
    parser.add_argument("--alpha-quality", type=int, default=78)
    parser.add_argument("--method", type=int, default=4)
    parser.add_argument("--psnr-floor", type=float, default=38.0)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--force", action="store_true", help="Ignora caché de hashes y reevalúa todos."
    )
    parser.add_argument(
        "--record-existing", action="store_true", help="Registra hashes actuales sin recomprimir."
    )
    parser.add_argument("--cache-file", type=Path, default=DEFAULT_HASH_CACHE)
    parser.add_argument("--qa-sheet", type=Path, default=None)
    args = parser.parse_args()

    params_sig = f"q{args.quality}_a{args.alpha_quality}_m{args.method}_p{args.psnr_floor:.1f}"
    sprites = iter_classic_sprites(SKINS_DIR)
    if args.record_existing:
        recorded = {
            p.relative_to(SKINS_DIR).as_posix(): sha256_bytes(p.read_bytes()) for p in sprites
        }
        save_hash_cache(args.cache_file, params_sig, recorded)
        print(f"Hashes registrados sin recomprimir: {len(recorded)} sprites -> {args.cache_file}")
        return 0

    cache_data = {} if args.force else load_hash_cache(args.cache_file)
    cached_files = cache_data.get("files", {}) if cache_data.get("params") == params_sig else {}

    qa_before: dict[str, tuple[Image.Image, int]] = {}
    if args.qa_sheet:
        heaviest = sorted(sprites, key=lambda p: p.stat().st_size, reverse=True)[:4]
        for p in heaviest:
            im = Image.open(p)
            im.seek(0)
            qa_before[p.relative_to(SKINS_DIR).as_posix()] = (
                im.convert("RGBA").copy(),
                p.stat().st_size,
            )

    tasks = [
        (
            p,
            args.quality,
            args.alpha_quality,
            args.method,
            args.psnr_floor,
            args.dry_run,
            cached_files.get(p.relative_to(SKINS_DIR).as_posix(), ""),
        )
        for p in sprites
    ]
    with ProcessPoolExecutor(max_workers=max(1, args.workers)) as pool:
        reports = list(pool.map(_worker_optimize, tasks))

    before_total = sum(r.before_bytes for r in reports)
    after_total = sum(r.after_bytes for r in reports)
    updated_count = sum(1 for r in reports if r.updated)
    skipped_count = sum(1 for r in reports if r.note == "already-optimized")
    min_psnr_all = min((r.min_psnr for r in reports if r.updated), default=99.0)
    saved_mb = (before_total - after_total) / 1e6
    pct = (1.0 - after_total / before_total) * 100.0 if before_total else 0.0
    print(
        f"Sprites clásicos: {updated_count}/{len(reports)} optimizados ({skipped_count} ya en caché) | "
        f"{before_total / 1e6:.2f} MB -> {after_total / 1e6:.2f} MB "
        f"(-{saved_mb:.2f} MB / -{pct:.1f}%) | min_PSNR={min_psnr_all:.1f} dB"
    )

    if not args.dry_run:
        next_hashes = {r.rel: r.final_sha256 for r in reports if r.final_sha256}
        save_hash_cache(args.cache_file, params_sig, next_hashes)

    if args.qa_sheet and not args.dry_run:
        by_rel = {r.rel: r for r in reports}
        samples = []
        for rel, (before_im, b_sz) in qa_before.items():
            p = SKINS_DIR / rel
            im_after = Image.open(p)
            im_after.seek(0)
            r = by_rel[rel]
            samples.append(
                (rel, before_im, im_after.convert("RGBA").copy(), b_sz, r.after_bytes, r.min_psnr)
            )
        render_qa_sheet(samples, args.qa_sheet)
        print(f"QA sheet guardado: {args.qa_sheet}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
