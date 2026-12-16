# Historial de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y
[versionado semántico](https://semver.org/lang/es/).

## [0.9.0] — 2026-12-16

### Añadido

- Estructura en tres capas —esqueleto, módulos y personalización— con `docs/estructura.md` como
  mapa: `modulos/{catalogo,copias,trail,laboratorio}/`, `personalizacion/ejemplo/` y las recetas
  de ejemplo en `modulos/catalogo/recetas.ejemplo.json`.
- Guía interactiva en el panel (botón «¿Cómo va esto?»): recorre las vistas y subsecciones,
  resalta el elemento de cada paso y no interviene si no se abre.
- Alta de aplicaciones como creador: tipo (estática · servicio · contenedor) y categoría como
  únicos datos obligatorios; identificador, puerto, ruta y acceso se deducen (estática va a
  `apps-hub` y comparte su puerto; servicio toma el primer puerto libre desde 8800) y el comando
  generado crea la carpeta, el `index.html` de partida y las entradas del catálogo y del agente.

### Cambiado

- Barra de la interfaz en cinco pestañas —Resumen · Contenedores · Aplicaciones · Enlaces ·
  Ajustes—, con Copias, Registro y Acceso como subsecciones de Ajustes. En escritorio el Resumen
  estrena rejilla propia de dos columnas.
- El campo del catálogo `negocio` pasa a llamarse `categoria` (la interfaz lee ambos); la
  portada de apps-hub y su documentación de ejemplo usan ese nombre.
- Las tarjetas conservan su acento de color tras el cambio de nombre: el CSS gana los selectores
  por `data-categoria`, conserva los de `data-negocio` y añade color para las categorías nuevas.
- La maqueta del esqueleto añade el módulo Conexiones MCP y su guía pasa a trece pasos.

### Quitado

- El sondeador simulado `agente/agente.mjs` sale del repositorio: el estado lo da el agente.

## [0.8.3] — 2026-12-15

### Cambiado

- El estado de las tarjetas ya no lo escribe un sondeador aparte: el agente sondea también las
  apps del catálogo (clave `catalogo` en `agent.json`) y expone en `GET /api/v1/estado` un bloque
  `panel` con métricas del host, última sonda y 24 muestras de historial por app.
- La interfaz se alimenta de `catalogo.json` + ese bloque; `estado.json` solo queda como respaldo
  mientras el agente instalado no traiga el bloque.

## [0.8.2] — 2026-12-15

### Cambiado

- El panel dice una sola versión (`PANEL_VERSION`): se acabaron el `v0.4` escrito a mano en
  Acerca/Alcance/pie y el «agente v0.1» que venía del sondeador simulado. La versión del agente
  se pregunta en vivo a `/api/tkpanel/estado`.
- Registro plegable: secciones y días como `details`, repetidos agrupados por acción y app en
  ventanas de 5 min, y las lecturas automáticas apartadas tras un desplegable.
- El refresco automático del panel se detiene con la pestaña oculta y baja a 60 s; la salud de
  las copias se deduce de la auditoría en vez de pedir `copias` a cada app.
- Las lecturas del refresco se marcan `auto` y el agente las guarda como tales (también en error).
- Acerca: texto al día (sin «nueve verbos» ni «copias son la v1.0»).

## [0.8.1] — 2026-12-12

### Añadido

- Verbo `registro`: devuelve las acciones y los sucesos de los últimos 7 días.
- Sucesos por transición: el sondeo (60 s) alimenta el estado, pero solo se anota cuando algo
  cambia —caída con su motivo, vuelta con el tiempo caído—. La causa se lee del contenedor parado:
  código de salida y marca de OOM.
- Vista Registro con dos listas en lenguaje llano: acciones y sucesos. 11 pruebas.

### Cambiado

- Consultar el registro no se audita: leer el historial no ensucia el historial.
- Retención de sucesos: 7 días, podada sola.

## [0.8.0] — 2026-12-12

### Añadido

- Clasificación de contenedores: dónde vive el estado (`fuera`, `dentro`, `memoria`), qué publica y
  dónde, privilegios, socket de Docker, límites, y si cumple la política de laboratorio, con la lista
  de lo que le falta. Se expone en el verbo `contenedores` y el panel lo muestra en etiquetas.
- `nucleo/`: servidor propio del panel. Sirve la interfaz y guarda el acceso con TOTP, diez códigos
  de recuperación de un solo uso, sesión con «recordar dispositivo», bloqueo tras cinco intentos,
  CSRF, re-autenticación para verbos destructivos y registro de accesos. 21 pruebas.

### Cambiado

- El repositorio deja de ser solo un puente que otra aplicación importa: incluye el servidor que
  se ejecuta. El puente se queda como modo heredado para quien ya tenga un panel con sesión.

## [0.7.1] — 2026-12-12

### Cambiado

- La foto **ya no se toma sola** al detener: ocupa el sistema de ficheros completo del contenedor y
  en un VPS pequeño eso se nota. Detener tiene dos botones, «Sí, detener» y «Con foto antes», y la
  foto también se puede pedir a mano con el botón Foto.
- Si se elige «Con foto antes» y la foto falla, no se detiene.

## [0.7.0] — 2026-12-12

### Añadido

- Verbo `foto`: guarda la definición (`inspect`), el sistema de ficheros (`export`) y los datos de
  montajes y volúmenes de un contenedor, con manifiesto y sha256 por pieza.
- Verbo `fotos`: lista las fotos de una app.
- Verbo `recrear`: devuelve un contenedor a como estaba. Para el actual en vez de borrarlo lo
  renombra a `<nombre>.antes-<fecha>`, crea el nuevo con la definición guardada y restaura los datos.
- El panel pide confirmación al detener y **toma la foto antes**: si la foto falla, no se detiene.

## [0.6.3] — 2026-12-12

### Añadido

- Aviso de contenedores desaparecidos: el panel guarda la última lista vista y, si un contenedor
  deja de existir, lo señala en rojo con la hora en que se vio por última vez. El agente no
  tiene verbo de borrado, así que una desaparición solo puede venir de la consola.

## [0.6.2] — 2026-12-12

### Añadido

- Verbo `contenedores`: lista todos los contenedores del host con imagen, estado, puertos y si
  está declarado o protegido. Solo lectura.
- Las acciones admiten contenedores que no están en el catálogo, con nombre validado y
  **nunca** sobre los protegidos (409). Todo queda en la auditoría.
- El panel muestra una sección «Contenedores» al final, con las mismas tarjetas y botones que
  una app. Los protegidos salen sin acción.

## [0.6.1] — 2026-12-12

### Añadido

- Cada tarjeta con copias muestra la antigüedad de la última («copia hace 2 h»), en verde si
  es reciente y en ámbar si pasa de 36 h.
- Panel de avisos «Copia con problemas» cuando el temporizador registró un error posterior a
  la última copia buena, con la hora y el motivo exacto.
- El estado se calcula en el panel con el verbo `copias` y la auditoría: sin binario nuevo y
  sin reiniciar nada.

## [0.6.0] — 2026-12-12

### Añadido

- Vista **Directorio**: alta guiada de una app desde el panel (identificador, nombre, negocio,
  tipo, puerto, acceso, ruta de datos y contenedor).
- Validación en el navegador: identificador libre y con formato, puerto libre y en rango, ruta
  absoluta, contenedor válido.
- El panel genera **un comando** que respalda `agent.json` y `catalogo.json`, añade la app a
  los dos y reinicia el agente. Nada se aplica solo: el operador lo pega en el servidor.
- Lista de apps ya declaradas, con marca de cuáles gestiona el agente.

## [0.5.8] — 2026-12-12

### Añadido

- El agente lee el temporizador de copias (`/etc/systemd/system/tkpanel-copia.timer`) y
  devuelve su programación en `estado` y en `copias`. Solo lectura: no reescribe unidades.
- La hoja «Copias» del panel muestra «Copia diaria a las 04:00 · N copias guardadas».

## [0.5.7] — 2026-12-12

### Añadido

- `--copia`: copia todas las apps con rutas declaradas y sale, pensado para un temporizador de
  systemd. Registra cada copia en la auditoría con origen `temporizador`.

## [0.5.6] — 2026-12-12

### Añadido

- `--diagnostico`: comprueba desde el propio sandbox del servicio la identidad, la
  configuración, el secreto, la escritura en sus carpetas, el acceso a las rutas de cada app,
  la capacidad de devolver el dueño y el proxy de Docker. Solo lectura sobre los datos.

## [0.5.5] — 2026-12-12

### Corregido

- La copia guarda el `uid`/`gid` original de cada ruta y la restauración lo devuelve. Sin
  esto, lo restaurado quedaba con el dueño del servicio y el contenedor perdía la escritura.
- La restauración trabaja en `/var/tkpanel/restaurar` y sincroniza el contenido sobre el
  destino: no necesita escribir en la carpeta padre ni renombrar directorios.
- Sobrescribir un archivo existente se hace borrando y creando (el permiso necesario es el de
  la carpeta, no el del archivo).

### Añadido

- La unidad de ejemplo incluye `CAP_CHOWN` y documenta por qué.

## [0.5.4] — 2026-12-12

### Corregido

- Se puede restaurar sin renombrar carpetas ni tocar el padre del destino.

## [0.5.3] — 2026-12-12

### Corregido

- El área de trabajo de la restauración sale del árbol de datos, que puede no ser escribible.

## [0.5.2] — 2026-12-12

### Corregido

- La copia se arma en un directorio `.parcial` y se renombra al terminar: un fallo a medias
  ya no deja una copia «incompleta» con nombre definitivo en el listado.
- La tarjeta de un contenedor del host muestra «con agente» cuando el agente responde, en vez
  de «sin agente» para siempre.

## [0.5.1] — 2026-12-12

### Corregido

- El empaquetado ya no llama a `tar`: se escribe y se lee ustar en Node. El sandbox de
  systemd hacía fallar el binario externo con `ENOSYS` y la copia se negaba. Sin binarios
  externos, la copia funciona en el servicio y el archivo sigue siendo un tar.gz normal
  (se abre con `tar`, 7-Zip o lo que sea).
- El identificador de copia incluye segundos (`bk-AAAAMMDD-HHMMSS`): dos copias en el mismo
  minuto ya no chocan.

## [0.5.0] — 2026-12-12

### Añadido

- `backup`: empaqueta las rutas declaradas de una app en `datos.tar.gz` con manifiesto y
  `sha256`, escribe primero un temporal y renombra al final, y aplica retención.
- `copias`: lista las copias de una app con fecha, tamaño y número de ficheros.
- `restore`: verifica el `sha256`, extrae en un directorio hermano del destino (renombrado
  atómico), exige la app detenida y conserva lo anterior con el sufijo `.antes-de-<id>`.
- Interfaz: botones «Copiar» y «Copias», con listado y restauración confirmada desde el móvil.
- Pruebas: `agente/pruebas-copias.cjs`, 12 casos (copia, listado, hash, 409 con la app arriba,
  404 de copia inexistente, 400 de id mal formado, 409 de archivo alterado).

## [0.4.1] — 2026-12-11

### Añadido

- Prevuelo de montajes: antes de arrancar, parar o reiniciar se comprueba que las fuentes
  bind del contenedor existan y sean del tipo correcto. Si no, el agente responde 409 y no
  toca el servicio. `ps` devuelve la lista de problemas.
- `CAP_DAC_READ_SEARCH` en la unidad de systemd para poder comprobar rutas de otro usuario,
  sin conceder escritura.

## [0.4.0] — 2026-12-11

### Añadido

- Agente de host como binario único (Node SEA), sin dependencias en el servidor.
- Nueve verbos cerrados con esquema estricto; `deploy`, `backup` y `restore` responden 501.
- Firma HMAC-SHA256 con ventana de 30 s y antirreproducción por nonce.
- Auditoría en JSONL con hora, verbo, app, resultado y origen.
- `docker-socket-proxy` con lista blanca: sin `exec`, sin imágenes, sin volúmenes y sin borrado.
- Acciones en la interfaz con confirmación y resultado real; cada app declara si el agente la
  puede gestionar.
- Puente firmado en el panel con descubrimiento de la IP del host en la red de Docker.
- El secreto se entrega al servicio con `LoadCredential` de systemd.

## [0.1.0] — 2026-12-11

Primera versión pública: **Espejo**, de solo lectura.

### Añadido

- Catálogo declarativo `catalogo.json` con apps, negocios, puertos y puntos de salud.
- Agente de sondeo con latencia, código y tamaño reales.
- Métricas del servidor desde `/proc` y `statfs`.
- Historial de sondeos y eventos en SQLite (`node:sqlite`).
- Interfaz móvil primero, sin build step y compatible con CSP estricta.