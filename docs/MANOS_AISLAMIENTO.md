# Aislamiento de las manos (T-042)

Las «manos» de MEKA pueden crear, mover y borrar archivos en las carpetas que autorizas con
`writable: true`. Además de la protección del propio Core, cada cambio lo ejecuta un proceso con
una **segunda capa del sistema operativo** (integridad baja de Windows), que es la que impide
escribir fuera de esas carpetas.

## Las capas, de fuera a dentro

| Capa | Qué hace | Dónde |
|---|---|---|
| 1. Política | Solo carpetas autorizadas, rutas resueltas sin `..` ni enlaces fuera, archivos protegidos (`.env`, llaves, `.git`...) | `core/hands/policy.py`, `writer.py` |
| 2. Permiso | Cada cambio se pide en la isla (`agent.confirm`); sin respuesta, nada | `core/hands/changes.py` |
| 3. Restauración | Copia en un git «sombra» antes de cambiar; se puede deshacer | `core/hands/restore.py` |
| **4. Sistema operativo** | **El cambio lo ejecuta un proceso de integridad baja: Windows le impide escribir fuera de las carpetas autorizadas** | `core/hands/sandbox.py`, `lowproc.py`, `sandbox_worker.py` |

## Opciones evaluadas

Equipo de referencia: i5-8265U, 16 GB, sin GPU dedicada, Windows 11.

| Opción | Aislamiento | Coste en este equipo | Fricción | Veredicto |
|---|---|---|---|---|
| **Integridad baja de Windows** (elegida) | El kernel aplica «no escribir hacia arriba»: el proceso solo escribe en objetos etiquetados como bajos | ~0 MB fijos; un proceso Python de ~0,2 s por cambio | Ninguna: sin administrador, sin cuentas nuevas | ✅ |
| Usuario restringido + NTFS | Fuerte (otra cuenta, permisos solo en las carpetas) | ~0 MB | Pide administrador, crear y mantener otra cuenta y su contraseña, y ejecutar el Core o un servicio con ella | Más fricción para el mismo resultado |
| Docker Desktop + WSL2 | Fuerte (contenedor con montajes solo de las carpetas) | 2-4 GB de RAM, virtualización en el firmware, montajes de Windows lentos | Instalar y mantener Docker | Demasiado pesado para este equipo |

## Cómo funciona la integridad baja

1. La primera vez que se cambia algo en una carpeta `writable`, MEKA la etiqueta como de
   integridad baja: `icacls <carpeta> /setintegritylevel (OI)(CI)L`. Es tu carpeta: no
   hace falta ser administrador. Tú (integridad media) sigues usándola como siempre.
   Va **sin `/T`**: Windows propaga la etiqueta heredable a lo que ya había (también a lo que
   tiene la herencia de permisos desactivada) sin cruzar junctions. Con `/T`, `icacls` las
   recorre y deja en integridad baja archivos de fuera de la carpeta.
2. Tras el permiso y el punto de restauración, el Core escribe el trabajo en
   `%USERPROFILE%\AppData\LocalLow\MEKA\jobs` y lanza `sandbox_worker.py` con un token de
   integridad baja (`CreateProcessAsUserW`; lo mismo que usan los navegadores para sus pestañas).
3. El trabajador (solo biblioteca estándar, `python -I -B`) vuelve a comprobar que la ruta está
   dentro de la carpeta y aplica el cambio. Si intentara escribir en cualquier otro sitio
   (Documentos, Escritorio, el proyecto, el registro), **Windows devuelve acceso denegado**.

Comprobado en `tests/test_hands_sandbox.py`: simulando un fallo del Core que deja pasar una ruta
de fuera, el trabajador la acepta pero Windows la deniega (HTTP 403).

## Carpetas que nunca admiten cambios

Etiquetar una carpeta afecta a todo lo que contiene. Por eso, una carpeta que **sea, contenga o
esté dentro** de cualquiera de estas queda en **solo lectura** aunque diga `writable: true`, y
`icacls` no se ejecuta sobre ella:

- el proyecto de MEKA (el código que el Core ejecuta), `data/`, `.env` y `.git`;
- la carpeta de tokens y las rutas configuradas `paths.memory_db` y `paths.hands_dir`;
- el Python que ejecuta MEKA (el entorno virtual y la instalación base).

Ejemplos típicos: tu carpeta de usuario o el Escritorio si MEKA está instalado ahí. Se comprueba
al cargar la configuración y otra vez justo antes de `icacls`, comparando rutas resueltas e
identidad en disco. La lectura sigue igual, con sus protecciones. Lo avisan el log al arrancar y
`python run.py config`. Para escribir, autoriza una subcarpeta aparte (p. ej. `~/Ordenar`).

### Si una versión anterior ya etiquetó MEKA

MEKA no revierte etiquetas por su cuenta. Para comprobarlo, en PowerShell (cambia las rutas):

```powershell
icacls "C:\ruta\PROJECT-MEKA"
icacls "C:\ruta\PROJECT-MEKA\data" /T /C | Select-String "Low Mandatory|obligatorio bajo"
```

Está etiquetado si aparece `Mandatory Label\Low Mandatory Level` (en español, «Nivel
obligatorio bajo»). Mira también el proyecto entero, la carpeta que autorizaste y, si las
moviste, las de `memory_db` y `hands_dir`. Para revertirlo, cierra MEKA y ejecuta sobre la
carpeta que se etiquetó (la que tenía `writable: true`):

```powershell
icacls "C:\ruta\carpeta" /setintegritylevel "(OI)(CI)M" /T /C
```

Aquí sí hace falta `/T`: las versiones que etiquetaban con `/T` dejaron etiquetas propias en las
subcarpetas. `/T` cruza las junctions, así que también pone nivel medio (el normal) fuera.

Las comillas son necesarias en PowerShell. Después vuelve a comprobarlo. Si la etiqueta estuvo
puesta, un proceso de integridad baja pudo escribir en esos archivos: conviene revisar los
cambios del código (`git status`) y, ante la duda, generar tokens nuevos.

## Límites conocidos

- Un proceso bajo **puede leer** lo que tu usuario puede leer. La lectura ya la controla la capa
  1 y las manos de lectura no usan este proceso.
- **Deshacer** lo ejecuta el Core (integridad media) desde su copia de restauración: es la red
  de seguridad y solo escribe las rutas que guardó antes.
- Fuera de Windows no hay integridad baja: las carpetas `writable` se rechazan (HTTP 503).
  `hands.sandbox: off` quita la capa 4 y solo existe para pruebas.
- Quitar la etiqueta de una carpeta si dejas de autorizarla:
  `icacls <carpeta> /setintegritylevel "(OI)(CI)M" /T /C`. Sin `/T` solo basta si la etiquetó
  por primera vez la versión actual (lo heredado sigue a la raíz): las anteriores dejaron
  etiquetas propias en las subcarpetas, que seguirían en bajo con todo su contenido.
- `icacls /T` **sí cruza las junctions**: con la orden anterior, quita antes las que apunten
  fuera (`rmdir` borra solo el enlace) o asume que su destino quedará en nivel medio.
- Las versiones anteriores etiquetaban con `/T`: si una carpeta `writable` tenía una junction
  hacia fuera, parte del destino pudo quedar en integridad baja. MEKA no lo revierte: compruébalo
  y, sobre la carpeta de destino, ejecuta la misma orden (con `/T /C`).
- Sin `/T`, lo que tenga una **etiqueta propia** (no heredada) la conserva: por ejemplo, una
  subcarpeta que quedó en nivel medio tras revertir con `/T`. Windows denegará los cambios ahí
  (403); se arregla con `icacls <subcarpeta> /setintegritylevel "(OI)(CI)L"`.
- Lo que **muevas** desde otro sitio del mismo disco llega sin etiqueta y no la recibe hasta que
  MEKA vuelva a preparar la carpeta (al primer cambio tras reiniciar).
- Un **enlace duro** dentro de una carpeta `writable` comparte la etiqueta con el archivo
  original, esté donde esté.

## Endurecimiento (paquete B)

- **Nombres de ruta**: se rechaza (400), en lectura y escritura y de nuevo en el trabajador, todo
  componente con `:` (flujos NTFS alternativos: `.env:x`, `ok.txt:evil`), nombres reservados de
  Windows (`CON`, `NUL`, `COM1`..., con o sin extensión) y nombres terminados en punto o espacio.
- **Denylist ampliada** (sin distinguir mayúsculas): `.git-credentials`, `.netrc`, `.npmrc`,
  `.pypirc`, `*.ppk`, `*.gpg`, `*.asc`, `*.kdbx`, `*.tfstate`, `*.tfvars`, `secrets.*`,
  `credentials*`, `id_*`, `.aws`, `.azure`, `.kube`, `.docker`...
- **Ejecutables y scripts** (`.bat .cmd .ps1 .vbs .js .hta .lnk .exe .dll .reg .py .jar`...):
  `hands.block_executables: true` (por defecto) los rechaza (403) al escribir o mover. Con `false`
  se permiten, pero el permiso lleva `danger: true` y un aviso en el resumen.
- **Permiso informado**: el payload de `agent.confirm` añade `details.preview` (primeros ~300
  caracteres del contenido) y `details.danger` (bool).
- **Deshacer**: antes de tocar nada revalida que cada ruta (y sus padres) siga resolviéndose dentro
  de la carpeta; si una subcarpeta pasó a ser un enlace o junction que sale, aborta todo (409).
- **Trabajador**: recibe la raíz también por línea de comandos y exige que coincida con la del JSON.

## Puntos de restauración y poda

- El git «sombra» vive en `data/hands/<carpeta>.git` (nunca dentro de tu carpeta) y solo guarda los
  archivos que cada operación va a tocar.
- Cada punto de restauración es un **commit sin padre**, colgado de su propia referencia
  (`refs/meka/ops`), no una cadena de commits. Así, al podar una operación se borra su referencia y
  `git gc` libera sus objetos.
- `hands.restore_keep` (por defecto **200**) fija cuántas operaciones deshacibles se conservan por
  carpeta; las más antiguas se podan. El `git gc` se lanza en segundo plano al podar 50 o más
  operaciones o, si se podó algo, como mucho una vez al día.
- Deshacer una operación ya podada devuelve **410**: es tan antigua que ya no está en el historial.

## Configuración

```yaml
hands:
  sandbox: low_integrity      # low_integrity (por defecto) | off (solo pruebas)
  block_executables: true     # true: rechaza crear/mover ejecutables y scripts | false: solo avisa
  restore_keep: 200           # operaciones deshacibles que se conservan por carpeta
  folders:
    ordenar: {path: "~/Ordenar", writable: true}
```
