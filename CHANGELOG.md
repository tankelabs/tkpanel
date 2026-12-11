# Historial de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y
[versionado semántico](https://semver.org/lang/es/).

## [0.1.0] — 2026-12-11

Primera versión pública: **Espejo**, de solo lectura.

### Añadido

- Catálogo declarativo `catalogo.json` con apps, negocios, puertos y puntos de salud.
- Agente de sondeo HTTP cada 30 s con latencia, código y tamaño reales.
- Métricas del servidor desde `/proc` y `statfs`: CPU, RAM, carga, disco y uptime.
- Historial de sondeos y eventos en SQLite (`node:sqlite`, sin dependencias).
- Interfaz móvil primero, sin build step y compatible con CSP estricta.
- Vistas de panel, registro y detalle por aplicación; filtros y búsqueda.
- Estado explícito **sin agente** para lo que la v0.1 no puede comprobar.

### Notas

- No ejecuta acciones ni accede al demonio de Docker a propósito.
