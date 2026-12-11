# Roadmap

Cada versión se publica cuando su criterio de terminado se cumple y se verifica en un servidor
real, no en una maqueta.

## v0.1 — Espejo ✅

Inventario, sondeos, métricas, registro e interfaz móvil. Solo lectura.

**Terminado cuando:** el panel abre desde el móvil, todas las apps declaradas tienen un estado
verificado y ninguna acción puede modificar el servidor.

## v0.4 — Operador ✅

- Agente en el host como servicio de systemd, escuchando solo en loopback.
- Verbos cerrados: `ps`, `health`, `logs`, `up`, `down`, `restart`, `deploy`, `backup`.
- Secreto compartido entre panel y agente (HMAC con marca de tiempo y cuerpo validado).
- Botones de acción con confirmación y registro de auditoría por usuario y origen.
- Registros por app con cola corta y streaming.
- Alertas por Telegram cuando una app cambia de estado.

**Terminado cuando:** reiniciar una app desde el móvil funciona en menos de 5 s, cada acción
queda en la auditoría con su origen, y una inyección de comandos en cualquier campo no ejecuta
nada.

## v1.0 — Directorio

- `/app` deja de ser una vitrina: plantillas instalables y alta guiada.
- Retirada de una app sin borrar sus datos.
- Copias programadas con retención y destino local o remoto.
- Validación del catálogo antes de aplicar, con reversión al estado anterior.

**Terminado cuando:** instalar y retirar una app de plantilla no requiere tocar la terminal.

## v1.5 — Confiable

- Restauración **verificada**: se restaura en un contenedor aparte y se comprueba el contenido.
- Puente con un asistente de chat: «reinicia Trail» ejecuta el mismo verbo auditado.

## v2.0 — Multisede

- Varios servidores con un agente por máquina.
- Roles y permisos (RBAC) para clientes o equipo.
- Panel central con vista por negocio y por servidor.
