"""Detector de datos sensibles: contraseñas con contexto y tokens de GitHub, sin falsos
positivos evidentes ni retroceso catastrófico."""

import time

import pytest

from ai.privacy import detect

TOKEN = "github_pat_" + "A1b2C3d4E5" * 8  # Falso, con la forma de uno real


@pytest.mark.parametrize(
    "text",
    [
        "mi contraseña del banco es Abc12345",
        "La contraseña de mi wifi es: Casa#2024",
        "mi clave de la cuenta del banco es 9x8y7z",
        "el password para gmail = hunter2$",
        "el NIP de mi tarjeta es 4821",
        f"usa este token {TOKEN} para subirlo",
    ],
)
def test_detects(text):
    assert detect(text)


@pytest.mark.parametrize(
    "text",
    [
        "olvidé mi contraseña",
        "olvidé la contraseña del banco",
        "cómo cambio la contraseña",
        "¿cómo cambio la contraseña de mi wifi?",
        "la contraseña del wifi es muy larga",
        "la clave del éxito es trabajar duro",
        "la contraseña de la junta es secreta",
        "¿qué es un github_pat_ y para qué sirve?",
    ],
)
def test_no_false_positives(text):
    assert detect(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "contraseña" + " de la" * 20000,
        "contraseña de" + " " * 50000 + "x",
        "clave " + "de a " * 20000 + "es",
        "github_pat_" * 5000,
    ],
)
def test_no_catastrophic_backtracking(text):
    start = time.perf_counter()
    detect(text)
    assert time.perf_counter() - start < 1
