// Copia este archivo como secrets.h (git lo ignora) y rellénalo. No lo compartas.
#pragma once

#define WIFI_SSID "tu-wifi"
#define WIFI_PASSWORD "tu-clave"

// IP del PC con MEKA Core en tu red (ipconfig → Dirección IPv4)
#define MEKA_HOST "192.168.1.50"
#define MEKA_PORT 8765

// El token del robot (python scripts/clientes.py crear robot --scopes ..., ver robot/README.md) o el
// remoto (data/api_token_remote). Nunca el completo (data/api_token): con estos, aunque alguien
// abra el robot, no ve nada privado ni aprueba permisos.
#define MEKA_TOKEN ""
