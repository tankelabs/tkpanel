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
- `deploy`, `backup` y `restore` responden 501: llegan en la v1.0.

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

**Permisos.** El agente necesita *leer* las rutas para copiarlas, y *escribir* en ellas para
restaurar. Para copiar basta `CAP_DAC_READ_SEARCH` (incluida en la unidad). Para restaurar
hace falta que el usuario del servicio pueda escribir en el destino: o los datos viven en una
ruta con grupo compartido (lo recomendable), o habría que añadir `CAP_DAC_OVERRIDE`, que es
mucho más de lo que el agente necesita para el resto de verbos.

## El proxy

`docker-socket-proxy.yml` permite inspeccionar contenedores, leer registros y
arrancar/parar/reiniciar. Deja fuera `exec`, imágenes, volúmenes, redes y el **borrado** de
contenedores (`DELETE=0`).

Aviso honesto: el demonio de Docker no tiene permisos por acción. El proxy no distingue
«reiniciar» de «matar»; lo que sí garantiza es que el agente no puede crear, borrar ni
ejecutar nada.