# Estructura: esqueleto, módulos y personalización

Tres capas. El esqueleto es lo que todo usuario tiene; los módulos añaden capacidad y se quitan
sin tocar el resto; la personalización es de cada uno y no aporta capacidad.

## Carpetas

| Carpeta | Qué es | Capa |
|---|---|---|
| `agente/` | El binario del host: verbos cerrados, sondeo, fotos, copias | esqueleto |
| `nucleo/` | Servidor propio: sirve la interfaz, acceso TOTP, sesiones, CSRF | esqueleto |
| `panel/` | Interfaz estática (cinco pestañas), sin build step | esqueleto |
| `puente/` | Modo heredado: si otro panel aloja TKPanel, presta su sesión | opcional |
| `modulos/catalogo/` | Recetas de apps que se pueden instalar | módulo |
| `modulos/copias/` | Copia diaria de rutas declaradas, retención 7 días | módulo |
| `modulos/trail/` | Integración con Trail: casillas y camino sugerido | integración |
| `modulos/laboratorio/` | Política de aislamiento para contenedores de prácticas | integración |
| `personalizacion/ejemplo/` | Cursos, marca, apps propias | personalización |

## Las cinco pestañas del esqueleto

Resumen · Contenedores · Aplicaciones · Enlaces · Ajustes.

Copias, Registro y Acceso son subsecciones de Ajustes. Enlaces (cursos) es personalización,
pero vive como pestaña.

## Reglas

- **`hermes-agent` no es esqueleto.** Es un cliente MCP más; quien use Claude u otro cliente no lo
  instala. Va como integración de conexiones MCP.
- **El proxy de socket sí es andamiaje.** Sin él el panel no ve ni un contenedor; el socket de
  Docker no se monta nunca directamente.
- **Sin dominio, sin DNS y sin abrir puertos.** Túnel, IP y móvil: el punto de partida de quien
  alquila su primer VPS.
- **Túneles en plural**: Tailscale/Headscale, Cloudflare Tunnel, WireGuard propio, ZeroTier, frp,
  SSH inverso. La vista Acceso dice cuál está activo y cómo comprobarlo.
- **Trail no es la razón para elegir el panel.** Lo diferencial son los verbos cerrados con firma,
  el prevuelo de montajes, la clasificación de contenedores y la ruta que funciona sin dominio.
- **Un repo por ahora**, con carpetas que ya se comporten como repos futuros. Se separa el catálogo
  cuando pase de ~30 recetas, haya un primer colaborador o pida licencia propia (CC-BY-4.0).
