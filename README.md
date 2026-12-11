# TKPanel

**Panel de administración para un VPS con muchas apps.** Lee el estado real de lo que
corre en el servidor, lo muestra agrupado por negocio y —en la siguiente versión— lo
administra sin exponer el demonio de Docker a la web.

![Panel](docs/capturas/proto-01-panel.png)

`AGPL-3.0` · `v0.1 · Espejo (solo lectura)` · `Node ≥ 22, cero dependencias`

---

## Qué es

Una carpeta de aplicaciones que además se puede operar. En vez de una portada de tarjetas
bonitas que no dice nada, cada tarjeta es un servicio declarado, sondeado de verdad y con su
historial.

- Inventario declarativo en un `catalogo.json` que vive en Git.
- Sondeo HTTP real cada 30 s: código, tamaño y latencia medidos.
- CPU, RAM, carga, disco y uptime leídos de `/proc` y `statfs` del servidor.
- Historial en SQLite y vista de registro.
- Interfaz móvil primero, sin build step y compatible con una CSP estricta.

![Registro](docs/capturas/proto-02-registro.png)

## Qué no es (todavía)

- **No arranca, no detiene, no reinicia nada.** Es un espejo: no puede romper lo que muestra.
- No despliega desde Git como Coolify o Dokploy, ni gestiona PHP, MySQL, FTP o correo como
  HestiaCP o CloudPanel. No compite con ellos.
- No ve contenedores Docker: el panel corre dentro de un contenedor sin acceso al demonio,
  así que esas apps aparecen como **sin agente**, con el motivo a la vista. El agente de la
  v0.4 es exactamente eso que falta.

## Probarlo en tres comandos

```bash
cp catalogo.ejemplo.json panel/catalogo.json
python3 -m http.server 8000 -d panel      # sirve la interfaz
node agente/agente.mjs --dir panel --una  # un sondeo y sale
```

Abre <http://127.0.0.1:8000/>. El propio panel saldrá en verde; las apps de ejemplo que no
tengas levantadas saldrán en rojo con su código real. Para el bucle continuo, quita `--una`.

Cada app del catálogo se declara así:

```json
{
  "id": "api",
  "nombre": "API",
  "negocio": "producto",
  "tipo": "servicio",
  "origen": "proceso",
  "probe": "http://127.0.0.1:3000/health",
  "abrir": "http://127.0.0.1:3000/",
  "puerto": 3000,
  "acceso": "privada"
}
```

## Cómo está hecho

```
catalogo.json ──> agente.mjs ──> estado.json ──> panel (HTML/CSS/JS)
                     │
                     └──> tkpanel.db (SQLite: sondeos y eventos)
```

- `agente/agente.mjs` — Node puro: `fetch` con `AbortController`, `node:sqlite`, escritura
  atómica del estado. Sin dependencias.
- `panel/` — un `index.html`, un `app.css` y un `app.js`. Sin framework, sin build, sin
  estilos en línea (funciona bajo `style-src 'self'`).
- El panel relee `estado.json` cada 15 s. Si el agente se cae, muestra la antigüedad del
  último sondeo en lugar de mentir.

El camino a la v0.4 y el modelo de seguridad están en [docs/arquitectura.md](docs/arquitectura.md):
un agente en el host con **verbos cerrados** (`ps`, `health`, `logs`, `up`, `down`, `restart`,
`deploy`, `backup`, `restore`) y sin `docker.sock` en el proceso que sirve HTML.

## Estado

| Versión | Qué añade | Estado |
|---|---|---|
| **v0.1 Espejo** | Inventario real, métricas, registro, móvil | ✅ En uso |
| v0.4 Operador | Agente con verbos cerrados, acciones, auditoría, alertas Telegram | Planeada |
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
