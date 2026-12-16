# Instalación del agente en el host

El agente vive en el host porque es quien puede hablar con Docker. El panel vive en un
contenedor y **nunca** monta el socket: se comunica con el agente por la red interna y con
firma HMAC.

## Requisitos

- Linux con systemd y Docker.
- Un proxy de socket con lista blanca: `docker-socket-proxy.yml` (incluido).
- El binario `tkpanel-agent` (compilado con Node SEA, sin necesidad de Node en el host).

## Pasos

1. Copiar el paquete y el binario:

```bash
sudo mkdir -p /opt/tkpanel /etc/tkpanel /var/log/tkpanel
sudo cp docker-socket-proxy.yml agent.ejemplo.json tkpanel-agent.service.example /opt/tkpanel/
sudo install -m 755 -o root -g root tkpanel-agent /usr/local/bin/tkpanel-agent
```

2. Generar el secreto compartido con el panel:

```bash
sudo sh -c 'openssl rand -hex 32 > /etc/tkpanel/secret && chmod 600 /etc/tkpanel/secret'
```

3. Levantar el proxy:

```bash
sudo docker compose -f /opt/tkpanel/docker-socket-proxy.yml up -d
```

4. Configurar y arrancar:

```bash
sudo cp /opt/tkpanel/agent.ejemplo.json /etc/tkpanel/agent.json
sudo cp /opt/tkpanel/tkpanel-agent.service.example /etc/systemd/system/tkpanel-agent.service
sudo systemctl daemon-reload && sudo systemctl enable --now tkpanel-agent
```

5. Comprobar:

```bash
systemctl status tkpanel-agent --no-pager | head -5
sudo ss -tlnp | grep 8791
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://172.17.0.1:8791/api/v1/restart -d '{}'
```

Debe estar `active (running)`, escuchar **solo** en la IP interna de Docker, y responder
**401** a una petición sin firma.

## Reglas que aplica el agente

- Nueve verbos cerrados; ningún comando libre.
- El `id` de la app se busca en su catálogo; no se acepta una ruta ni un nombre arbitrario.
- Antes de arrancar, parar o reiniciar comprueba que las fuentes de montaje del contenedor
  siguen existiendo y son del tipo correcto. Si no, se niega con 409 en lugar de tumbar el
  servicio.
- Los contenedores de la lista `protegidas` no se tocan nunca.
- `deploy` responde 501: no despliega desde Git a propósito.

## Directorio: dar de alta apps desde el panel

La pestaña **Directorio** no escribe nada: valida los datos y genera un comando que se pega en
el servidor. Ese comando respalda `agent.json` y el catálogo, añade la app a los dos y
reinicia el agente.

Las rutas que usa van en `panel/rutas.json`, junto a la página (no se versiona; hay una
plantilla en `panel/rutas.ejemplo.json`):

```json
{ "agente": "/etc/tkpanel/agent.json", "catalogo": "/srv/tkpanel/panel/catalogo.json", "datos": "/srv" }
```

`datos` es la raíz de las rutas de datos que propone el alta (estática: `<datos>/apps-hub/<id>`;
servicio: `<datos>/<id>`); por defecto `/srv`.

Si falta ese archivo, el panel usa los valores por defecto y el comando generado no apuntará a
tu catálogo: revísalo antes de pegarlo.

## Comprobar antes de tocar

El agente trae un modo de solo lectura que verifica, **dentro del mismo sandbox del servicio**,
todo lo que necesita: identidad, configuración, secreto, escritura en sus carpetas, lectura y
escritura de las rutas de cada app, si puede devolver el dueño original y si el proxy de Docker
responde.

```bash
sudo sh -c 'sed "s#^ExecStart=.*#ExecStart=/usr/local/bin/tkpanel-agent --diagnostico#; s#^Type=.*#Type=oneshot#; s#^Restart=.*#Restart=no#" /etc/systemd/system/tkpanel-agent.service > /etc/systemd/system/tkpanel-diag.service; systemctl daemon-reload; systemctl start tkpanel-diag; journalctl -u tkpanel-diag --no-pager -o cat | tail -15; rm -f /etc/systemd/system/tkpanel-diag.service; systemctl daemon-reload'
```

Sale una lista `OK / AVISO / FALLA` y el recuento. Cualquier `FALLA` explica por sí sola qué
falta, sin abrir el servicio ni tocar datos.

## Copias y restauración

Cada app declara en la configuración las rutas que se copian:

```json
{ "id": "mi-app", "contenedor": "mi-app", "rutas": ["/srv/mi-app"], "retencion": 5 }
```

`backup` empaqueta esas rutas en `copiasDir/<app>/bk-AAAAMMDD-HHMMSS/datos.tar.gz`, con un
manifiesto (`copia.json`) que guarda rutas, recuento, tamaños y `sha256`. Se conservan las
últimas `retencion` copias y las más viejas se borran.

`restore` comprueba el `sha256` antes de extraer, exige que la app esté detenida, y deja el
contenido anterior al lado con el sufijo `.antes-de-<id>`.

**Permisos.** Tres cosas, y ninguna es `CAP_DAC_OVERRIDE`:

1. `CAP_DAC_READ_SEARCH` para leer y recorrer rutas de otro usuario (comprobar montajes y
   empaquetar).
2. `CAP_CHOWN` para devolver a los archivos su `uid`/`gid` original al restaurar: el servicio
   escribe como root y, sin esto, lo restaurado quedaría con el dueño equivocado.
3. `ReadWritePaths` con las rutas declaradas, para que el sandbox deje escribir justo ahí.

Si los datos viven bajo `/root`, `ProtectHome=read-only` los deja en solo lectura salvo lo
listado en `ReadWritePaths`. La carpeta de trabajo del agente (`/var/tkpanel`) debe seguir
siendo de root: si se cambia de dueño, el servicio pierde la escritura porque no tiene
`CAP_DAC_OVERRIDE`.

## Copia diaria automática

El agente tiene un modo `--copia` que recorre todas las apps con rutas declaradas y sale. Se
engancha a un temporizador de systemd, sin `cron` y sin pasar por el panel:

```bash
sudo sh -c 'sed "s#^ExecStart=.*#ExecStart=/usr/local/bin/tkpanel-agent --copia#; s#^Type=.*#Type=oneshot#; s#^Restart=.*#Restart=no#" /etc/systemd/system/tkpanel-agent.service > /etc/systemd/system/tkpanel-copia.service'
```

```bash
sudo sh -c 'printf "%s\n" "[Unit]" "Description=TKPanel copia diaria de las apps" "" "[Timer]" "OnCalendar=*-*-* 04:00:00" "Persistent=true" "RandomizedDelaySec=15m" "" "[Install]" "WantedBy=timers.target" > /etc/systemd/system/tkpanel-copia.timer; systemctl daemon-reload; systemctl enable --now tkpanel-copia.timer'
```

`Persistent=true` recupera la copia si el servidor estaba apagado a esa hora. Cada ejecución
queda en la auditoría con origen `temporizador`.

## El proxy

`docker-socket-proxy.yml` permite inspeccionar contenedores, leer registros y
arrancar/parar/reiniciar. Deja fuera `exec`, imágenes, volúmenes, redes y el **borrado** de
contenedores (`DELETE=0`).

Aviso honesto: el demonio de Docker no tiene permisos por acción. El proxy no distingue
«reiniciar» de «matar»; lo que sí garantiza es que el agente no puede crear, borrar ni
ejecutar nada.