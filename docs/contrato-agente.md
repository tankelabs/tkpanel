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

### `deploy` — Desplegar versión o actualizar
- **Método:** `POST /api/v1/deploy`
- **Body:** `{ "app": "shipped", "version": "1.2.0" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "deploy", "app": "shipped", "version": "1.2.0" }`

### `backup` — Ejecutar copia de seguridad
- **Método:** `POST /api/v1/backup`
- **Body:** `{ "app": "bodegacontrol" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "backup", "app": "bodegacontrol", "size": "318 MB", "ms": 1400 }`

### `restore` — Restaurar copia verificada
- **Método:** `POST /api/v1/restore`
- **Body:** `{ "app": "bodegacontrol", "backup_id": "bk-20261210-0700" }`
- **Respuesta (200 OK):** `{ "ok": true, "action": "restore", "app": "bodegacontrol", "verified": true }`

---

## 3. Códigos de Error Comunes

- `400 Bad Request`: JSON mal formado, campos faltantes o verbos no permitidos.
- `401 Unauthorized`: Firma HMAC ausente, inválida o timestamp expirado (>30s).
- `404 Not Found`: El `id` de aplicación no existe en `catalogo.json`.
- `409 Conflict`: Acción no aplicable (ej. intentar iniciar una app que ya está arriba, o espacio insuficiente para backup).
- `500 Internal Error`: Fallo de ejecución en el comando del sistema (Docker / systemd / restic).