// Copia este archivo como secrets.h (git lo ignora) y rellénalo. No lo compartas.
#pragma once

#define WIFI_SSID "tu-wifi"
#define WIFI_PASSWORD "tu-clave"

// IP del PC con MEKA Core en tu red (ipconfig → Dirección IPv4)
#define MEKA_HOST "192.168.1.50"
#define MEKA_PORT 8765

// El token REMOTO: el contenido de data/api_token_remote. No uses el completo (data/api_token):
// con el remoto, aunque alguien abra el robot, no ve nada privado ni aprueba permisos.
#define MEKA_TOKEN ""
