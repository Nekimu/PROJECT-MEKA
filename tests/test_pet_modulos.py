"""Red de seguridad del frontend modular (pet/web/js/*.js, pet/web/css/*.css).

`node --check pet/web/pet.js` ya no valida casi nada: la UI está repartida en módulos que
`pet/web/index.html` carga con <script>/<link> y comparten el espacio global `window.MEKA_APP`
(`M.state`, `M.els`, `M.fn`, `M.cfg`). Estos tests vigilan que ese cableado no se rompa.
"""

import re
import shutil
import subprocess
from pathlib import Path

import pytest

WEB = Path(__file__).resolve().parent.parent / "pet" / "web"
INDEX = WEB / "index.html"
pytestmark = pytest.mark.skipif(not INDEX.exists(), reason="sin pet/web/index.html")

# innerHTML con plantilla `...${...}...`: riesgo de XSS si lo interpolado no está escapado.
# Trinquete: el recuento actual no puede crecer (bájalo cuando se sanee alguno). Lista blanca por
# archivo: solo SVG de iconos propios, sin datos externos.
INNERHTML_PLANTILLAS_MAX = 2
INNERHTML_LISTA_BLANCA = {"js/04-avatar-states.js", "js/10-settings-theme.js"}


def _html() -> str:
    return INDEX.read_text(encoding="utf-8")


def _refs(etiqueta: str, atributo: str) -> list[str]:
    """Referencias locales (sin esquema ni '//') de <script src> o <link href>."""
    patron = rf"<{etiqueta}\b[^>]*\b{atributo}=\"([^\"]+)\""
    refs = re.findall(patron, _html())
    return [r.split("?")[0] for r in refs if not re.match(r"^([a-z]+:)?//|^[a-z]+:", r)]


def _scripts() -> list[str]:
    return _refs("script", "src")


def _estilos() -> list[str]:
    return [r for r in _refs("link", "href") if r.endswith(".css")]


def _en_disco(sub: str, patron: str) -> set[str]:
    return {p.relative_to(WEB).as_posix() for p in (WEB / sub).rglob(patron)}


def test_todo_js_y_css_de_los_modulos_esta_en_index():
    assert _en_disco("js", "*.js") - set(_scripts()) == set(), "js/ sin <script> en index.html"
    assert _en_disco("css", "*.css") - set(_estilos()) == set(), "css/ sin <link> en index.html"


def test_toda_referencia_local_de_index_existe():
    faltan = [
        r for r in [*_scripts(), *_estilos(), *_refs("link", "href")] if not (WEB / r).exists()
    ]
    assert faltan == [], f"index.html referencia archivos inexistentes: {sorted(set(faltan))}"


def test_sin_referencias_duplicadas():
    for nombre, refs in (("script", _scripts()), ("css", _estilos())):
        dup = sorted({r for r in refs if refs.count(r) > 1})
        assert dup == [], f"{nombre} cargado más de una vez: {dup}"


def test_orden_de_carga():
    scripts = _scripts()
    modulos = [s for s in scripts if re.fullmatch(r"js/\d+[a-z]?-.*\.js", s)]
    assert modulos, "no hay módulos js/NN-*.js"
    assert modulos == sorted(modulos), "los módulos js/NN-* deben cargarse en orden numérico"
    # 00-core-state crea window.MEKA_APP y lee window.MEKA_SKINS (skins/manifest.js): van antes
    assert scripts.index(modulos[0]) > scripts.index("skins/manifest.js")
    assert "MEKA_APP = " in (WEB / modulos[0]).read_text(encoding="utf-8")
    # Ningún módulo anterior al primero usa el espacio global, y pet.js (arranque) va el último
    assert scripts[-1] == "pet.js"
    for s in scripts[: scripts.index(modulos[0])]:
        assert "MEKA_APP" not in (WEB / s).read_text(encoding="utf-8"), (
            f"{s} usa MEKA_APP antes de 00-"
        )


@pytest.mark.skipif(shutil.which("node") is None, reason="node no está en PATH")
@pytest.mark.parametrize("ruta", sorted(_en_disco("js", "*.js") | {"pet.js", "icons.js"}))
def test_node_check(ruta):
    r = subprocess.run(
        ["node", "--check", str(WEB / ruta)], capture_output=True, text=True, check=False
    )
    assert r.returncode == 0, r.stderr


def _innerhtml_con_plantilla() -> dict[str, int]:
    asignacion = re.compile(r"\.innerHTML\s*\+?=\s*`")
    cuenta: dict[str, int] = {}
    for js in sorted((WEB / "js").rglob("*.js")):
        texto = js.read_text(encoding="utf-8")
        for m in asignacion.finditer(texto):
            fin = texto.find("`", m.end())
            cuerpo = texto[m.end() : fin if fin != -1 else len(texto)]
            if "${" in cuerpo:
                clave = js.relative_to(WEB).as_posix()
                cuenta[clave] = cuenta.get(clave, 0) + 1
    return cuenta


def test_innerhtml_con_plantillas_no_crece():
    cuenta = _innerhtml_con_plantilla()
    fuera = set(cuenta) - INNERHTML_LISTA_BLANCA
    assert not fuera, (
        f"innerHTML con ${{}} fuera de la lista blanca: {sorted(fuera)} (usa textContent o escapa)"
    )
    assert sum(cuenta.values()) <= INNERHTML_PLANTILLAS_MAX
