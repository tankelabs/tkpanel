# Contrato del Agente TKPanel v0.4

Documento de especificación técnica para el agente de host (`tkpanel-agent`).
Diseñado para correr en el VPS Hostinger como servicio de `systemd`, escuchando **exclusivamente** en la interfaz interna de la red de Docker (la IP del host en la red de Docker (`172.17.0.1:8791` por defecto)), inaccesible desde Internet.

---

## 1. Principios de Diseño

1. **Verbos cerrados:** El agente **nunca** acepta comandos de shell ni cadenas arbitrarias (`sh`, `bash`, `exec`). Solo acepta 9 verbos fijos con un esquema estricto de argumentos validados.
2. **Identidad por ID de catálogo:** Las acciones operan sobre el `id` declarado en `catalogo.json`. El agente lee el catálogo local para saber qué contenedor o proceso corresponde a ese `id`.
3. **Autenticación HMAC-SHA256:** Toda petición HTTP POST incluye cabeceras de firma obligatorias:
   - `X-TK-Timestamp`: Marca de tiempo Unix en milisegundos (validez máxima: 30 segundos).
   - `X-TK-Nonce`: Identificador único por petición (antirreproducción).
   - `X-TK-Signature`: HMAC-SHA256 calculado sobre `timestamp + "." + nonce + "." + JSON.stringify(body)` utilizando un secreto compartido guardado en `/etc/tkpanel/secret`.
4. **Auditoría obligatoria:** Cada petición recibida (válida, rechazada por firma, o fallida por ejecución) se escribe inmediatamente en `/var/log/tkpanel/audit.log` antes de retornar respuesta.

---

## 2. Los 9 Verbos del Agente

### `ps` — Estado de procesos / contenedores
- **Método:** `POST /api/v1/ps`
- **Body:** `{ "app": "bodegacontrol" }`
- **Respuesta (200 OK):** `{ "ok": true, "running": true, "pid": 58081, "container": "bodegacontrol", "uptime": "12d", "mem": "96 MB" }`

### `health` — Sondeo de salud
- **Método:** `POST /api/v1/health`
- **Body:** `{ "app": "trail" }`
- **Respuesta (200 OK):** `{ "ok": true, "status": 200, "ms": 12, "healthy": true }`

### `logs` — Consulta de registros
- **Método:** `POST /api/v1/logs`
- **Body:** `{ "app": "hermes", "lines": 50 }`
- **Respuesta (200 OK):** `{ "ok": true, "lines": ["10:14:02 GET / 200", ...] }`

### `up` — Iniciar aplicación
- **Método:** `POST /api/v1/up`
- **Body:** `{ "app": "pedidos" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "up", "app": "pedidos", "ms": 420 }`

### `down` — Detener aplicación
- **Método:** `POST /api/v1/down`
- **Body:** `{ "app": "parranda" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "down", "app": "parranda", "ms": 210 }`

### `restart` — Reiniciar aplicación
- **Método:** `POST /api/v1/restart`
- **Body:** `{ "app": "trail" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "restart", "app": "trail", "ms": 890 }`

### `copias` — Listar copias de una app
- **Método:** `POST /api/v1/copias`
- **Body:** `{ "app": "mi-app" }`
- **Respuesta (200 OK):** `{ "ok": true, "app": "mi-app", "copias": [{ "id": "bk-20261212-025213", "creada": "…", "bytes": 243, "ficheros": 3, "rutas": 1 }] }`

### `backup` — Copiar los datos de una app
- **Método:** `POST /api/v1/backup`
- **Body:** `{ "app": "mi-app" }`
- Solo copia las rutas declaradas en la configuración del agente (`rutas`). Una app sin rutas responde 409.
- **Respuesta (200 OK):** `{ "ok": true, "id": "bk-20261212-025213", "bytesCopia": 243, "bytesOrigen": 10, "ficheros": 3, "sha256": "…", "rutas": ["/srv/app"], "ms": 41, "borradas": [] }`

### `restore` — Restaurar una copia verificada
- **Método:** `POST /api/v1/restore`
- **Body:** `{ "app": "mi-app", "backup_id": "bk-20261212-025213" }`
- Se comprueba el `sha256` del archivo antes de extraer nada; si no coincide, 409 y no se toca el disco.
- La app tiene que estar **detenida**: si el contenedor corre, 409.
- El contenido anterior no se borra: queda al lado con el sufijo `.antes-de-<id>`.
- Lo anterior se copia a un área propia (`/var/tkpanel/restaurar/antes-<id>-<carpeta>`), fuera del árbol de datos: no hace falta escribir en la carpeta padre.
- El manifiesto guarda el `uid`/`gid` original y la restauración lo devuelve, porque el servicio escribe como root.
- **Respuesta (200 OK):** `{ "ok": true, "backup_id": "bk-20261212-025213", "restauradas": ["/srv/app"], "anteriores": ["/var/tkpanel/restaurar/antes-bk-20261212-025213-app"], "ficheros": 3, "propietario": "devuelto", "ms": 19 }`

### `deploy` — Desplegar versión o actualizar
- **Método:** `POST /api/v1/deploy`
- **Body:** `{ "app": "mi-app", "version": "1.2.0" }`
- **Respuesta:** `501` — llega en una versión posterior. Hoy el agente lo anuncia en lugar de fingirlo.

---

## 3. Códigos de Error Comunes

- `400 Bad Request`: JSON mal formado, campos faltantes o verbos no permitidos.
- `401 Unauthorized`: Firma HMAC ausente, inválida o timestamp expirado (>30s).
- `404 Not Found`: El `id` de aplicación no existe en `catalogo.json`.
- `409 Conflict`: Acción no aplicable (ej. intentar iniciar una app que ya está arriba, o espacio insuficiente para backup).
- `500 Internal Error`: Fallo de ejecución en el comando del sistema (Docker / systemd / restic).