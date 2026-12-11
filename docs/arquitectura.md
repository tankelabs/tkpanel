# Arquitectura

## Principio

El panel se ve desde fuera y el servidor se toca desde dentro, con la menor superficie posible.
Tres piezas y una regla: **el proceso que sirve HTML nunca ejecuta comandos**.

```
navegador ──HTTPS/Tailscale──> TKPanel (contenedor)
                                   │  HTTP + HMAC, red interna
                                   v
                            tkpanel-agent (systemd en el host, 127.0.0.1:8791)
                                   │  docker compose · systemctl · restic
                                   v
                        apps: compose, static, node, sqlite
```

## Piezas

### 1. Panel (v0.1: estático + lector de estado)

Sirve la interfaz y lee `estado.json`. No tiene credenciales del servidor ni ejecuta nada.
En la v0.1 ni siquiera hay API: si el agente no corre, la página muestra la antigüedad del
último estado.

### 2. Agente (v0.1: sondeador; v0.4: operador)

Proceso pequeño en el host. En la v0.1 solo hace peticiones HTTP y escribe estado. A partir de
la v0.4 escucha en loopback y acepta **verbos cerrados**, nunca comandos libres:

| Verbo | Argumentos permitidos | Efecto |
|---|---|---|
| `ps` | app | lista el proceso o contenedor de una app |
| `health` | app | sondeo con código y latencia |
| `logs` | app, líneas (1–500) | últimas líneas del registro |
| `up` / `down` | app | arranca o para |
| `restart` | app | reinicia |
| `deploy` | app, id de versión | aplica un cambio declarado |
| `backup` | app | copia según su política |
| `restore` | app, copia, destino de prueba | restaura y verifica |

Cada petición se valida con esquema, se firma con HMAC (cuerpo + marca de tiempo) y se registra
antes de ejecutarse. Si el esquema no cuadra, no se toca nada.

### 3. Catálogo

`catalogo.json` es la fuente de verdad y vive en Git. La interfaz lo lee; en la v1.0 lo escribe
con diff previo, confirmación y reversión al commit anterior si la aplicación falla.

## Por qué no se monta `docker.sock` en el panel

Portainer y Coolify montan el socket del demonio en el contenedor de la interfaz. Cualquier XSS,
dependencia comprometida o fallo de autenticación en esa interfaz equivale a **root en el host**,
porque quien hable con el socket puede lanzar un contenedor privilegiado.

TKPanel separa los dos papeles: la interfaz es tonta y el agente solo entiende ocho verbos.
Un fallo en la interfaz, en el peor caso, produce una acción registrada y reversible.

## Despliegue de referencia

1. El panel se sirve detrás de un proxy privado (Tailscale Serve de ejemplo) o en un puerto alto.
2. El agente corre como usuario sin privilegios dentro del grupo que puede hablar con Docker, y
   solo escucha en `127.0.0.1`.
3. La regla de cortafuegos deja el puerto del agente inaccesible desde fuera de la máquina.
4. Las copias van a un volumen distinto del de los datos y se prueba su restauración.

## Fuera de alcance

Hosting compartido (PHP, MySQL, FTP, DNS, correo), despliegue desde Git, orquestación de clústeres
y cualquier función que exija root en la interfaz. Si alguien necesita eso, ya existen Coolify,
HestiaCP o CloudPanel.
