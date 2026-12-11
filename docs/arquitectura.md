# Arquitectura

Tres piezas y una regla: **el proceso que sirve HTML nunca ejecuta comandos**.

```
navegador ──HTTPS/Tailscale──> panel (contenedor)
                                  │  POST /api/tkpanel/<verbo> (pide sesión)
                                  v
                            puente firmado (HMAC-SHA256)
                                  │  red interna de Docker
                                  v
                            tkpanel-agent (systemd en el host)
                                  │  HTTP a 127.0.0.1:2375
                                  v
                        docker-socket-proxy (lista blanca)
                                  │
                                  v
                            contenedores de la app
```

## Piezas

**Panel.** Interfaz estática servida por el panel del operador. Lee `estado.json` para el
inventario y llama al puente para las acciones. No tiene credenciales del servidor.

**Puente.** Módulo que vive junto al panel y firma cada acción: HMAC-SHA256 sobre
`timestamp.nonce.cuerpo`, ventana de 30 s, cuerpo máximo 8 KB. Descubre la IP del host en la
red de Docker leyendo `/proc/net/route`, así que un cambio de subred no lo rompe.

**Agente.** Binario único en el host. Escucha solo en la interfaz interna de Docker y expone
nueve verbos cerrados:

| Verbo | Argumentos | Efecto |
|---|---|---|
| `ps` | app | estado del contenedor y aviso de montajes |
| `health` | app | sondeo HTTP con código y latencia |
| `logs` | app, líneas (1–500) | últimas líneas del registro |
| `up` / `down` / `restart` | app | arranca, para, reinicia |
| `deploy` | app, versión | 501 en v0.4 |
| `backup` / `restore` | app | 501 en v0.4 |

Antes de actuar comprueba los montajes del contenedor: si una fuente desapareció o cambió de
tipo, se niega con 409 y el servicio sigue como estaba. Eso evita el fallo clásico de
reiniciar un contenedor cuyo compose cambió por debajo y dejarlo caído.

## Por qué no se monta `docker.sock` en el panel

Otros paneles montan el socket del demonio en el contenedor de la interfaz: un XSS o una
dependencia comprometida equivale a root en el host. Aquí el panel es tonto, el agente solo
entiende nueve verbos y el proxy no permite crear, borrar ni ejecutar nada dentro de un
contenedor.

## Fuera de alcance

Hosting compartido (PHP, MySQL, FTP, DNS, correo), despliegue desde Git y orquestación de
clústeres.
