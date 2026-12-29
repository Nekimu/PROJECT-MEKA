"""Revisa la configuración al arrancar y con `python run.py config` (T-009).

`core.config` sigue cargando igual (sin validar ni avisar); esto lee los mismos archivos y:
- clave desconocida: aviso con la ruta y una sugerencia; no impide arrancar, salvo que parezca
  una errata de una clave de seguridad o privacidad (la protección no estaría puesta);
- valor inválido en seguridad o privacidad, o YAML ilegible: el Core no arranca;
- valor inválido en lo demás: aviso y valor por defecto.

Los mensajes nunca incluyen valores: cualquiera podría ser un secreto.
"""

import copy
from dataclasses import dataclass, field
from difflib import get_close_matches
from pathlib import Path
from typing import get_args

import yaml
from pydantic import BaseModel, ValidationError

from core.config import DEFAULT_CONFIG_PATH, deep_merge, describe_yaml_error
from core.config_schema import SECURITY_PATHS, Config
from core.logger import setup_logger

logger = setup_logger("Config")

# El lector en C, si está, es unas 10 veces más rápido que el de Python
LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)

EXPECTED = {
    "bool_type": "true o false (sin comillas)",
    "int_type": "un número entero (sin comillas)",
    "float_type": "un número (sin comillas)",
    "string_type": "un texto (entre comillas)",
    "list_type": "una lista",
    "dict_type": "una sección con claves",
    "model_type": "una sección con claves",
    "greater_than_equal": "un número mayor o igual que {ge}",
    "greater_than": "un número mayor que {gt}",
    "less_than_equal": "un número menor o igual que {le}",
    "literal_error": "uno de estos valores: {expected}",
    "too_short": "una lista vacía o de {min_length} elementos",
    "too_long": "una lista de como mucho {max_length} elementos",
    "value_error": "{error}",
}


@dataclass
class Problem:
    file: str
    path: tuple
    expected: str
    fatal: bool

    def __str__(self) -> str:
        where = ".".join(map(str, self.path))
        outcome = (
            "es de seguridad o privacidad: corrígelo para arrancar"
            if self.fatal
            else "se usa el valor por defecto"
        )
        return f"{self.file}: {where}: valor inválido; se esperaba {self.expected} ({outcome})"


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    fatal: bool = False
    problems: list[Problem] = field(default_factory=list)
    base: dict = field(default_factory=dict)  # config.yml sin lo local (para restaurar)
    merged: dict = field(default_factory=dict)  # Lo efectivo: config.yml con lo local


def _lookup(data, path: tuple) -> tuple[bool, object]:
    for key in path:
        if not isinstance(data, dict) or key not in data:
            return False, None
        data = data[key]
    return True, data


def _is_security(path: tuple) -> bool:
    """La clave es de seguridad, está dentro de una o es la sección que la contiene."""
    for pattern in SECURITY_PATHS:
        if all(p in ("*", str(k)) for p, k in zip(pattern.split("."), path, strict=False)):
            return True
    return False


def _inside_security(path: tuple) -> bool:
    """La ruta es una clave de seguridad o está dentro de una (sin contar las que la contienen)."""
    return any(
        len(path) >= len(parts)
        and all(p in ("*", str(k)) for p, k in zip(parts, path, strict=False))
        for parts in (pattern.split(".") for pattern in SECURITY_PATHS)
    )


def _typo_disables_security(intended: tuple, value) -> bool:
    """¿La clave que se quería escribir, o algo de lo escrito bajo ella, es de seguridad?"""
    if _inside_security(intended):
        return True
    if not isinstance(value, dict):
        return False
    return any(_typo_disables_security((*intended, key), item) for key, item in value.items())


def _data_path(loc: tuple, data) -> tuple:
    """Recorta la ruta de pydantic a claves que existen en el archivo (sin etiquetas de unión
    ni índices: se sustituye la lista entera)."""
    path = []
    for key in loc:
        if not isinstance(data, dict) or key not in data:
            break
        path.append(key)
        data = data[key]
    return tuple(path)


def _expected(error: dict) -> str:
    template = EXPECTED.get(error["type"], "otro tipo de valor")
    context = {k: str(v) for k, v in (error.get("ctx") or {}).items()}
    return template.format(**context).replace(" or ", " o ")


def _invalid(data: dict) -> dict[tuple, str]:
    """Ruta → qué se esperaba, de cada valor que no cumple el esquema."""
    try:
        Config.model_validate(data)
    except ValidationError as e:
        found: dict[tuple, str] = {}
        for error in e.errors(include_url=False, include_input=False):
            found.setdefault(_data_path(error["loc"], data), _expected(error))
        return found
    return {}


def _submodel(annotation) -> tuple[type[BaseModel] | None, bool]:
    """(modelo, es_un_diccionario_de_modelos) que hay dentro de una anotación."""
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return annotation, False
    args = get_args(annotation)
    is_map = getattr(annotation, "__origin__", None) is dict
    for arg in args[1:] if is_map else args:
        model, nested = _submodel(arg)
        if model:
            return model, is_map or nested
    return None, False


def _unknown_keys(data: dict, model: type[BaseModel], path: tuple = ()):
    """Genera (ruta, sugerencia) de las claves que el esquema no conoce."""
    fields = model.model_fields
    for key, value in data.items():
        if key not in fields:
            free = getattr(model, "free_names", False)
            close = get_close_matches(str(key), fields, n=1, cutoff=0.75 if free else 0.6)
            if close or not free:
                yield (*path, key), (*path, close[0]) if close else None
            continue
        sub, is_map = _submodel(fields[key].annotation)
        if sub is None or not isinstance(value, dict):
            continue
        items = value.items() if is_map else [(None, value)]
        for name, item in items:
            if isinstance(item, dict):
                where = (*path, key) if name is None else (*path, key, name)
                yield from _unknown_keys(item, sub, where)


def _read(path: Path) -> dict:
    """Lee un YAML; ValueError con un mensaje para el usuario si no se puede usar."""
    try:
        with path.open("r", encoding="utf-8") as f:
            data = yaml.load(f, Loader=LOADER) or {}
    except yaml.YAMLError as e:
        raise ValueError(describe_yaml_error(e, path.name)) from None
    except UnicodeDecodeError:
        raise ValueError(f"{path.name}: no está guardado en UTF-8") from None
    except OSError as e:
        raise ValueError(f"{path.name}: no se pudo leer ({type(e).__name__})") from None
    if not isinstance(data, dict):
        raise ValueError(f"{path.name}: el archivo debe ser una lista de «clave: valor»")
    return data


def check_config(config_path: str | Path | None = None) -> Report:
    path = Path(config_path) if config_path else DEFAULT_CONFIG_PATH
    local_path = path.with_name(f"{path.stem}_local{path.suffix}")
    report = Report()
    try:
        report.base = _read(path)
        local = _read(local_path) if local_path.is_file() else {}
    except ValueError as e:
        report.errors, report.fatal = [str(e)], True
        return report
    merged = report.merged = deep_merge(copy.deepcopy(report.base), local)

    def origin(where: tuple) -> str:
        return local_path.name if _lookup(local, where)[0] else path.name

    for where, suggestion in _unknown_keys(merged, Config):
        hint = f"; ¿querías decir {'.'.join(map(str, suggestion))}?" if suggestion else ""
        message = f"{origin(where)}: {'.'.join(map(str, where))} no existe{hint}"
        if suggestion and _typo_disables_security(suggestion, _lookup(merged, where)[1]):
            report.fatal = True
            report.errors.append(
                f"{message} Es de seguridad o privacidad: MEKA no arranca hasta que se corrija, "
                "porque la protección que querías poner no se está aplicando."
            )
        else:
            report.warnings.append(message)
    for where, expected in _invalid(merged).items():
        problem = Problem(origin(where), where, expected, _is_security(where))
        report.problems.append(problem)
        report.errors.append(str(problem))
        report.fatal = report.fatal or problem.fatal
    return report


def _use_defaults(settings: dict, report: Report):
    """Quita de `settings` cada valor inválido: vuelve el de config.yml (si el malo era local
    y aquel es válido) o el que el código usa cuando falta la clave."""
    base_invalid = _invalid(report.base)
    for problem in report.problems:
        found, parent = _lookup(settings, problem.path[:-1])
        if not found or not isinstance(parent, dict):
            continue
        key = problem.path[-1]
        in_base, value = _lookup(report.base, problem.path)
        if (
            in_base
            and problem.file != DEFAULT_CONFIG_PATH.name
            and problem.path not in base_invalid
        ):
            parent[key] = copy.deepcopy(value)
        else:
            parent.pop(key, None)


def startup_check(settings: dict, config_path: str | Path | None = None) -> bool:
    """Avisa de los problemas, corrige `settings` (in situ) y dice si se puede arrancar."""
    report = check_config(config_path)
    for message in report.warnings:
        logger.warning(message)
    for message in report.errors:
        logger.log(40 if report.fatal else 30, message)
    if report.fatal:
        logger.critical("Configuración no válida: MEKA no arranca (revisa con run.py config)")
        return False
    _use_defaults(settings, report)
    return True


def run_command(config_path: str | Path | None = None) -> int:
    """`python run.py config`: 0 si no hay errores (los avisos no cuentan), 1 si los hay."""
    from core.hands.policy import write_warnings  # Al usarlo: las manos no hacen falta antes

    report = check_config(config_path)
    report.warnings += write_warnings(report.merged)  # Al arrancar ya avisa `Hands`
    for label, messages in (("AVISO", report.warnings), ("ERROR", report.errors)):
        for message in messages:
            print(f"{label}  {message}")
    print(f"Configuración: {len(report.errors)} errores, {len(report.warnings)} avisos")
    return 1 if report.errors else 0
