"""model: "auto": el cerebro local se adapta al equipo (ai/hardware.py)."""

from types import SimpleNamespace

from ai import hardware
from ai.hardware import Hardware, choose
from ai.providers.ollama import OllamaProvider
from tests.fakes import FakeClient

# El de referencia: i5-8265U, UHD 620
LAPTOP = Hardware(ram_gb=15.9, cpu_physical=4, cpu_logical=8)
SMALL = Hardware(ram_gb=8.0, cpu_physical=2, cpu_logical=4)
GAMER = Hardware(ram_gb=32.0, cpu_physical=8, cpu_logical=16, gpu="RTX 4070", vram_gb=12.0)
MAC = Hardware(ram_gb=16.0, cpu_physical=8, cpu_logical=8, unified=True)
WORKSTATION = Hardware(ram_gb=64.0, cpu_physical=16, cpu_logical=32, gpu="RTX 4090", vram_gb=24.0)


def label(hw, installed=None):
    return choose(hw, installed).entry["label"]


def test_cada_equipo_recibe_su_modelo():
    assert "Gemma 3" in label(SMALL)  # 8 GB sin GPU: uno pequeño
    assert "12B" in label(GAMER)  # 12 GB de VRAM: 12B QAT cabe entero en la GPU
    assert "E4B" in label(MAC)  # 16 GB unificados: ~9,6 GB para el modelo
    assert "26B" in label(WORKSTATION)
    assert choose(LAPTOP).model in {n for e in hardware.CATALOG for n in e["names"]}


def test_sin_gpu_no_elige_modelos_que_irian_a_2_tok_s():
    big_ram_slow_cpu = Hardware(ram_gb=64.0, cpu_physical=4, cpu_logical=8)
    entry = choose(big_ram_slow_cpu).entry
    assert entry["cpu_ok"]  # Cabría un 12B, pero en 4 núcleos sería inusable


def test_usa_el_mejor_descargado_y_sugiere_el_ideal():
    choice = choose(GAMER, installed={"gemma3:1b", "gemma4:e4b-it-qat", "embeddinggemma:latest"})
    assert choice.model == "gemma4:e4b-it-qat"
    assert choice.suggestion == "ollama pull gemma4:12b-it-qat"
    ideal = choose(GAMER, installed={"gemma4:12b-it-qat"})
    assert ideal.suggestion is None
    nothing = choose(GAMER, installed=set())
    assert nothing.reason == "ninguno descargado"


def test_nombres_sin_etiqueta_equivalen_a_latest():
    catalog = [{"names": ["mi-modelo"], "ram_gb": 1, "cpu_ok": True, "label": "propio"}]
    assert choose(LAPTOP, {"mi-modelo:latest"}, catalog).model == "mi-modelo"


def test_avisa_si_cambias_de_equipo(tmp_path):
    state = tmp_path / "hardware.json"
    assert hardware.remember(choose(LAPTOP), state) is None  # Primera vez: nada que avisar
    assert hardware.remember(choose(LAPTOP), state) is None  # Mismo equipo
    notice = hardware.remember(choose(GAMER), state)
    assert notice and "Equipo distinto" in notice and choose(GAMER).model in notice


def test_la_huella_no_lleva_datos_personales():
    assert len(LAPTOP.fingerprint) == 12 and LAPTOP.fingerprint != GAMER.fingerprint


def _provider(monkeypatch, tmp_path, hw, installed, **settings):
    monkeypatch.setattr(hardware, "probe", lambda: hw)
    client = FakeClient("Hola")
    client.list = lambda: SimpleNamespace(models=[SimpleNamespace(model=m) for m in installed])
    settings = {"model": "auto", "auto_state": str(tmp_path / "hw.json"), **settings}
    return OllamaProvider(settings, client=client)


def test_proveedor_auto_se_ajusta_al_equipo(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, GAMER, ["gemma4:e4b-it-qat"])
    assert provider.model == "gemma4:12b-it-qat"  # Al arrancar: el ideal, sin preguntar a Ollama
    assert provider.thinking is False  # Gemma 4 sin razonamiento previo
    assert "num_thread" not in provider.options  # Con GPU, Ollama decide los hilos
    assert provider.check_health()  # Diagnóstico: pasa al mejor descargado
    assert provider.model == "gemma4:e4b-it-qat"


def test_proveedor_auto_en_cpu_usa_los_nucleos_fisicos(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, SMALL, ["gemma3:1b"])
    assert provider.options["num_thread"] == 2
    assert provider.capabilities == frozenset({"text"})  # gemma3:1b no ve imágenes


def test_lo_fijado_por_el_usuario_manda(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, SMALL, ["gemma3:1b"], thinking=True,
                         options={"num_thread": 3})  # fmt: skip
    assert provider.thinking is True and provider.options["num_thread"] == 3
    fixed = OllamaProvider({"model": "gemma3:1b"}, client=FakeClient())
    assert fixed.auto is None and fixed.model == "gemma3:1b"


def test_en_el_portatil_de_referencia_elige_gemma4_e2b():
    """Medido: E2B 9/10 a ~8 tok/s y 3 GB; gemma3:1b 8/10 pero clasificó un fraude como normal."""
    assert "E2B" in label(LAPTOP)
    assert choose(LAPTOP, {"gemma4-e2b-local:latest", "gemma3:1b"}).model == "gemma4-e2b-local"


def test_la_vision_la_dice_ollama(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, LAPTOP, ["gemma4-e2b-local:latest"])
    provider.client.show = lambda model: SimpleNamespace(capabilities=["completion", "thinking"])
    assert provider.check_health()
    assert provider.capabilities == frozenset({"text"})  # GGUF importado sin proyector


def test_sin_modelos_descargados_el_diagnostico_falla(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, LAPTOP, [])
    assert not provider.check_health()


# --- Hallazgos de la revisión ---


def test_32_gb_reales_cuentan_como_32():
    """Windows ve ~31,8 GB de 32 nominales: el umbral no puede ser exacto."""
    assert "E4B" in label(Hardware(ram_gb=31.8, cpu_physical=8, cpu_logical=16))


def test_una_gpu_pequena_nunca_empeora_la_eleccion():
    big = Hardware(ram_gb=64.0, cpu_physical=8, cpu_logical=16)
    small_gpu = Hardware(ram_gb=64.0, cpu_physical=8, cpu_logical=16, gpu="RTX 3050", vram_gb=4.0)
    assert label(small_gpu) == label(big)
    mid = Hardware(ram_gb=32.0, cpu_physical=8, cpu_logical=16, gpu="RTX 2060", vram_gb=6.0)
    assert "E4B" in label(mid)


def test_catalogo_propio_mal_escrito_no_rompe_el_arranque():
    assert choose(LAPTOP, catalog=[]).entry in hardware.CATALOG
    assert choose(LAPTOP, catalog=[{"label": "sin nombre"}, "basura"]).entry in hardware.CATALOG
    custom = [{"names": "chico", "ram_gb": 1}, {"names": ["grande"], "ram_gb": "3"}]
    choice = choose(LAPTOP, catalog=custom)
    assert choice.model == "grande" and choice.entry["label"] == "grande"  # Ordenado y con label


def test_hardware_json_corrupto_no_rompe(tmp_path):
    state = tmp_path / "hardware.json"
    for content in ("null", "[]", '"x"', "{roto"):
        state.write_text(content, encoding="utf-8")
        assert hardware.remember(choose(LAPTOP), state) is None


def test_un_nvidia_smi_que_falla_no_es_otro_equipo(tmp_path):
    state = tmp_path / "hardware.json"
    hardware.remember(choose(GAMER), state)
    glitch = Hardware(ram_gb=32.0, cpu_physical=8, cpu_logical=16, gpu_unknown=True)
    assert hardware.remember(choose(glitch), state) is None
    assert "RTX 4070" in state.read_text(encoding="utf-8")  # Se conserva lo bueno


def test_si_ollama_estaba_apagado_se_ajusta_en_el_primer_chat(monkeypatch, tmp_path):
    import asyncio

    provider = _provider(monkeypatch, tmp_path, GAMER, ["gemma3:1b"])
    real_list = provider.client.list
    provider.client.list = lambda: (_ for _ in ()).throw(ConnectionError("apagado"))
    assert not provider.check_health()  # Al arrancar, Ollama no respondía
    provider.client.list = real_list
    asyncio.run(provider.chat("s", [{"role": "user", "content": "hola"}]))
    assert provider.client.calls[-1]["model"] == "gemma3:1b"  # Usó lo descargado, no el ideal


def test_se_guarda_el_modelo_usado_no_el_ideal(monkeypatch, tmp_path):
    provider = _provider(monkeypatch, tmp_path, GAMER, ["gemma3:1b"])
    assert not (tmp_path / "hw.json").exists()  # Al construir aún no se sabe cuál se usará
    provider.check_health()
    assert '"model": "gemma3:1b"' in (tmp_path / "hw.json").read_text(encoding="utf-8")


def test_herramientas_externas_no_se_buscan_en_la_carpeta_actual(tmp_path, monkeypatch):
    (tmp_path / "nvidia-smi.exe").write_text("")
    (tmp_path / "nvidia-smi").write_text("")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("PATH", "")
    assert hardware.find_tool("nvidia-smi") is None
