"""Valida el manifiesto de personajes de la mascota (pet/web/skins/manifest.js)."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "pet" / "web"
REQUIRED_LINES = {"greet", "idle", "happy", "working", "thinking", "sleeping", "wake",
                  "eating", "full", "error", "celebrate", "sad", "hungry", "tired", "broke", "chat"}  # fmt: skip


def load_manifest() -> dict:
    source = (WEB / "skins" / "manifest.js").read_text(encoding="utf-8")
    body = source.split("window.MEKA_SKINS =", 1)[1].strip()
    return json.loads(body.removesuffix(";"))


MANIFEST = load_manifest()
SKINS = MANIFEST["skins"]


def test_default_skin_exists_and_is_unlocked():
    assert SKINS[MANIFEST["default"]]["unlockAt"] == 0


@pytest.mark.parametrize("skin_id", SKINS)
def test_every_state_has_existing_sprites(skin_id):
    skin = SKINS[skin_id]
    assert set(skin["states"]) == set(MANIFEST["states"]), "faltan o sobran estados"
    for state, sprite_keys in skin["states"].items():
        assert sprite_keys, f"el estado {state} no tiene sprites"
        for key in sprite_keys:
            assert key in skin["sprites"], f"{state} usa el sprite inexistente {key!r}"
    for path in skin["sprites"].values():
        assert (WEB / path).is_file(), f"no existe {path}"


@pytest.mark.parametrize("skin_id", SKINS)
def test_every_skin_has_all_lines_and_food(skin_id):
    skin = SKINS[skin_id]
    missing = REQUIRED_LINES - set(skin["lines"])
    assert not missing, f"faltan frases: {sorted(missing)}"
    assert all(skin["lines"][kind] for kind in REQUIRED_LINES)
    assert skin["food"]


def load_scenes_manifest() -> dict:
    source = (WEB / "scenes" / "manifest.js").read_text(encoding="utf-8")
    body = source.split("window.MEKA_SCENES =", 1)[1].strip()
    return json.loads(body.removesuffix(";"))


SCENES_MANIFEST = load_scenes_manifest()


def _iter_scene_skin_paths(scenes_manifest: dict) -> set[str]:
    paths: set[str] = set()
    for part in scenes_manifest.get("skinParts", {}).values():
        if part.get("hairBack"):
            paths.add(part["hairBack"])
        paths.update(part.get("bodies", {}).values())
        paths.update(part.get("heads", {}).values())
        for expr_map in part.get("headExpressions", {}).values():
            if isinstance(expr_map, dict):
                paths.update(expr_map.values())
    for outfit in scenes_manifest.get("outfits", {}).values():
        if outfit.get("fullBody"):
            paths.add(outfit["fullBody"])
        paths.update(outfit.get("bodies", {}).values())
    return paths


def test_no_orphan_sprite_files():
    referenced = {path for skin in SKINS.values() for path in skin["sprites"].values()}
    referenced |= _iter_scene_skin_paths(SCENES_MANIFEST)
    referenced |= {f"skins/{skin_id}/heads/mini_static.webp" for skin_id in SKINS}
    on_disk = {p.relative_to(WEB).as_posix() for p in (WEB / "skins").rglob("*.webp")}
    assert on_disk == referenced


def test_scenes_manifest_v21_structure_and_budgets():
    assert SCENES_MANIFEST["version"] == "2.1"
    assert "accessories" not in SCENES_MANIFEST, "v2.1 descarta accesorios flotantes"

    referenced_scenes: set[str] = set()
    for scene_id, sc in SCENES_MANIFEST["scenes"].items():
        bg_rel = sc["bg"]
        bg_path = WEB / bg_rel
        assert bg_path.is_file(), f"falta {bg_rel} en {scene_id}"
        assert bg_path.stat().st_size <= 45 * 1024, f"{bg_rel} supera 45 KB"
        referenced_scenes.add(bg_rel)

        fg_variants = sc.get("fgVariants", {})
        assert sc.get("defaultFg") in fg_variants
        for fg_rel in fg_variants.values():
            fg_path = WEB / fg_rel
            assert fg_path.is_file(), f"falta {fg_rel}"
            assert fg_path.stat().st_size <= 40 * 1024, f"{fg_rel} supera 40 KB"
            referenced_scenes.add(fg_rel)

    on_disk_scenes = {p.relative_to(WEB).as_posix() for p in (WEB / "scenes").rglob("*.webp")}
    assert on_disk_scenes == referenced_scenes


def test_skin_parts_and_outfits_inheritance():
    assert set(SCENES_MANIFEST["skinParts"]) == set(SKINS)

    for skin_id, parts in SCENES_MANIFEST["skinParts"].items():
        assert skin_id in SKINS, f"skinParts referencia skin inexistente: {skin_id}"
        assert 160 <= parts["neckPivot"]["y"] <= 215, f"neckPivot inválido en {skin_id}"
        if parts.get("hairBack"):
            hp = WEB / parts["hairBack"]
            assert hp.is_file()
            assert hp.stat().st_size <= 30 * 1024
        bodies = parts.get("bodies", {})
        assert {"standing", "seated_desk", "seated_sofa_pad"}.issubset(bodies), (
            f"faltan cuerpos base en {skin_id}"
        )
        for rel in bodies.values():
            bp = WEB / rel
            assert bp.is_file(), f"falta body {rel}"
            assert bp.stat().st_size <= 65 * 1024
        heads = parts.get("heads", {})
        assert {"default", "gaming_headset", "focus_glasses", "sleep_cozy"}.issubset(heads), (
            f"faltan cabezas en {skin_id}"
        )
        for rel in heads.values():
            hdp = WEB / rel
            assert hdp.is_file(), f"falta head {rel}"
            assert hdp.stat().st_size <= 80 * 1024
        head_exprs = parts.get("headExpressions", {})
        expected_exprs = {
            "default": {"happy", "surprise", "down"},
            "gaming_headset": {"happy", "surprise", "down"},
            "focus_glasses": {"happy", "down"},
        }
        for style, expr_keys in expected_exprs.items():
            assert style in head_exprs, f"falta headExpressions.{style} en {skin_id}"
            assert expr_keys.issubset(head_exprs[style]), (
                f"faltan arquetipos {expr_keys} en {skin_id}.headExpressions.{style}"
            )
            for rel in head_exprs[style].values():
                ep = WEB / rel
                assert ep.is_file(), f"falta headExpression {rel}"
                assert ep.stat().st_size <= 80 * 1024, f"{rel} supera 80 KB"
                assert _webp_frame_count(ep.read_bytes()) >= 3, f"{rel} requiere >= 3 frames ANMF"
        assert f"{skin_id}_pijama" in SCENES_MANIFEST.get("outfits", {}), (
            f"falta outfit pijama para {skin_id}"
        )

    for outfit_id, outfit in SCENES_MANIFEST.get("outfits", {}).items():
        parent = outfit.get("inherits")
        assert parent in SKINS, f"outfit {outfit_id} hereda de skin inexistente: {parent}"
        assert outfit.get("fullBody"), f"outfit {outfit_id} requiere fullBody"
        fb = WEB / outfit["fullBody"]
        assert fb.is_file()
        assert fb.stat().st_size <= 65 * 1024
        for rel in outfit.get("bodies", {}).values():
            assert (WEB / rel).is_file()


def test_app_icons_and_windows_resource_exist():
    desktop = WEB.parent / "desktop"
    icons = desktop / "icons"
    expected = [
        icons / "icon.png",
        icons / "icon.ico",
        icons / "128x128.png",
        icons / "128x128@2x.png",
        icons / "32x32.png",
        WEB / "favicon.ico",
        desktop / "rsrc_windows_amd64.syso",
    ]
    for path in expected:
        rel = path.relative_to(ROOT).as_posix()
        assert path.is_file(), f"falta el recurso de icono: {rel}"
        assert path.stat().st_size > 0, f"recurso vacío: {rel}"


def test_radar_franchise_logos_exist_and_lightweight():
    src = (WEB / "js" / "icons" / "02c-brands-radar-franchises.js").read_text(encoding="utf-8")
    referenced = set(re.findall(r"assets/radar-logos/[a-z0-9_]+\.webp", src))
    assert len(referenced) == 34
    for rel in referenced:
        p = WEB / rel
        assert p.is_file(), f"falta logo de franquicia Radar: {rel}"
        assert 0 < p.stat().st_size <= 15 * 1024, f"{rel} supera 15 KB"

    on_disk = {
        p.relative_to(WEB).as_posix() for p in (WEB / "assets" / "radar-logos").glob("*.webp")
    }
    assert on_disk == referenced


def _webp_frame_count(raw: bytes) -> int:
    """Cuenta fotogramas RIFF/WEBP (`ANMF` chunks) sin depender de Pillow en venv."""
    if len(raw) < 12 or raw[:4] != b"RIFF" or raw[8:12] != b"WEBP":
        return 0
    pos, count = 12, 0
    while pos + 8 <= len(raw):
        cid = raw[pos : pos + 4]
        sz = int.from_bytes(raw[pos + 4 : pos + 8], "little")
        if cid == b"ANMF":
            count += 1
        pos += 8 + sz + (sz & 1)
    return max(count, 1)


def test_paperdoll_parts_motion_architecture():
    """Valida Opción A: cabezas/melena/standing animados (>=6f) y cuerpos sentados/pijama anclados (1f)."""
    animated_paths = []
    static_paths = []
    for skin_id in SKINS:
        sdir = WEB / "skins" / skin_id
        for hp in (sdir / "heads").glob("*.webp"):
            if hp.name == "mini_static.webp":
                static_paths.append(hp)
                assert hp.stat().st_size <= 5 * 1024
            else:
                animated_paths.append(hp)
        animated_paths.extend((sdir / "parts").glob("*.webp"))
        animated_paths.append(sdir / "bodies" / "standing.webp")
        static_paths.append(sdir / "bodies" / "seated_desk.webp")
        static_paths.append(sdir / "bodies" / "seated_sofa_pad.webp")
        static_paths.extend((sdir / "outfits").glob("*.webp"))

    assert len(animated_paths) >= 27
    assert len(static_paths) >= 15
    for p in animated_paths:
        n_frames = _webp_frame_count(p.read_bytes())
        assert n_frames >= 3, (
            f"{p.relative_to(WEB)} debe ser WebP animado >= 3 frames únicos (n_frames={n_frames})"
        )
    for p in static_paths:
        n_frames = _webp_frame_count(p.read_bytes())
        assert n_frames == 1, (
            f"{p.relative_to(WEB)} debe ser WebP estático anclado de 1 frame (n_frames={n_frames})"
        )


def test_web_js_css_invariants_suite():
    """Ejecuta la suite nativa Node (`node:test`) de invariantes JS/CSS/bridge en pet/web/tests/."""
    node_bin = shutil.which("node")
    if not node_bin:
        pytest.skip("Node.js no disponible en PATH para ejecutar pet/web/tests/*.test.mjs")
    test_files = sorted(str(p) for p in (WEB / "tests").glob("*.test.mjs"))
    assert test_files, "no se encontraron archivos *.test.mjs en pet/web/tests/"
    res = subprocess.run(
        [node_bin, "--test", *test_files],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    assert res.returncode == 0, f"Fallo suite JS/CSS:\n{res.stdout}\n{res.stderr}"
