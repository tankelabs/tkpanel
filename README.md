# TKPanel

**Panel de administración para un VPS con muchas apps.** Lee el estado real de lo que corre
en el servidor y lo administra sin exponer el demonio de Docker a la web.

![Panel](docs/capturas/panel.png)

`AGPL-3.0` · `v0.9.0` · `Node ≥ 22 · sin dependencias en el host`

---

## Qué es

Una carpeta de aplicaciones que además se puede operar. Cada tarjeta es un servicio declarado,
sondeado de verdad, con su historial y sus botones.

- Inventario declarativo en un `catalogo.json` que vive en Git.
- Sondeo de estado con historial en SQLite.
- CPU, RAM, carga, disco y uptime leídos de `/proc` y `statfs`.
- **Acciones reales** sobre contenedores Docker: arrancar, parar, reiniciar, leer registros.
- **Copias y restauración**: `tar.gz` con manifiesto y `sha256`, restauración que se niega si
  el hash no cuadra y que conserva lo anterior junto al destino.
- Firma HMAC, auditoría de cada acción y lista de contenedores protegidos.
- Interfaz móvil primero, sin build step y compatible con una CSP estricta.

![Acciones](docs/capturas/acciones.png)

## Cómo está montado

```
navegador -> panel -> puente firmado -> agente (host) -> proxy de socket -> Docker
```

El panel no monta `docker.sock` ni ejecuta comandos. El agente solo entiende verbos cerrados y
habla con un proxy que no permite crear, borrar ni ejecutar dentro de contenedores.

Capas del producto (esqueleto, módulos y personalización) en
[docs/estructura.md](docs/estructura.md).

Detalle en [docs/arquitectura.md](docs/arquitectura.md), contrato completo en
[docs/contrato-agente.md](docs/contrato-agente.md) e instalación en
[docs/instalacion.md](docs/instalacion.md).

## Probarlo

Hacen falta dos piezas: el **agente** (sondea, habla con Docker y expone el estado) y el
**servidor del panel** (`nucleo/servidor.mjs`, que sirve la interfaz y guarda el acceso).

```bash
cp modulos/catalogo/recetas.ejemplo.json panel/catalogo.json
node agente/agente-host.cjs --config agente/agent.pruebas.json   # agente de ejemplo
node nucleo/servidor.mjs --config config.json                    # alta con TOTP y panel
```

Paso a paso, con systemd, cortafuegos y compilación del binario, en
[docs/instalacion.md](docs/instalacion.md).

## Qué no hace

- No despliega desde Git como Coolify o Dokploy, ni gestiona PHP, MySQL, FTP o correo como
  HestiaCP o CloudPanel. No compite con ellos.
- `deploy` responde 501: no despliega desde Git a propósito.
- No administra apps que vivan dentro de otro contenedor: solo contenedores del host.

## Estado

| Versión | Qué añade | Estado |
|---|---|---|
| v0.1 Espejo | Inventario, sondeos, métricas, registro | ✅ |
| v0.4 Operador | Agente con verbos cerrados, acciones, auditoría, proxy de socket | ✅ |
| v0.5 Copias | Copia, listado y restauración verificada por hash, con retención | ✅ |
| v0.6 Fotos | Foto de contenedor (definición, sistema, volúmenes) y `recrear` sin borrar | ✅ |
| v0.7 Clasificación | Dónde vive el dato, red, privilegios y política de laboratorio | ✅ |
| **v0.8 Registro y acceso** | Registro de dos listas (7 días), acceso TOTP propio, estado desde el agente | ✅ |
| v1.0 Directorio | Plantillas instalables, alta guiada, copias programadas | Planeada |
| v1.5 Confiable | Restauración verificada, puente con chat | Planeada |
| v2.0 Multisede | Varios servidores y clientes con RBAC | Planeada |

Detalle en [ROADMAP.md](ROADMAP.md).

## Licencia

**GNU AGPL-3.0.** Puedes usar, estudiar, modificar y redistribuir TKPanel, también dentro de
tu empresa. Si lo modificas y lo ofreces como servicio a través de una red, la licencia exige
publicar tu versión modificada.

**Licencia comercial.** Si necesitas integrar TKPanel en un producto cerrado, revenderlo sin
abrir tu código o tener soporte con compromiso de tiempo, se puede negociar una licencia
comercial: escribe a través de <https://tanklabs.dpdns.org> o abre un issue en este repositorio.

Copyright (c) 2026 TNK Labs · D.J.