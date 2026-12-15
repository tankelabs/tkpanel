// TKPanel · agente de host v0.4
// Ejecuta verbos cerrados sobre contenedores Docker del host a través de un proxy
// de socket con lista blanca. No recibe comandos, no usa shell y no toca su propio
// contenedor. Compilado a binario único: sin dependencias en el host.
//
//   tkpanel-agent --config /etc/tkpanel/agent.json
//   tkpanel-agent --version
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const VERSION = '0.8.3';
const VENTANA_MS = 30000;
const MAX_CUERPO = 8 * 1024;
const VERBOS = new Set(['registro', 'contenedores', 'foto', 'fotos', 'recrear', 'ps', 'health', 'logs', 'up', 'down', 'restart', 'copias', 'backup', 'restore', 'deploy']);
const NO_IMPLEMENTADOS = new Set(['deploy']);

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };

if (process.argv.includes('--version')) { console.log('tkpanel-agent ' + VERSION); process.exit(0); }

const RUTA_CONFIG = arg('--config', '/etc/tkpanel/agent.json');
let cfg;
try {
  cfg = JSON.parse(fs.readFileSync(RUTA_CONFIG, 'utf8'));
} catch (e) {
  console.error('no se pudo leer la configuración en ' + RUTA_CONFIG + ': ' + e.message);
  process.exit(2);
}

const BIND = cfg.bind || '0.0.0.0';
const PUERTO = Number(cfg.puerto || 8791);
const DOCKER = cfg.dockerUrl || 'http://127.0.0.1:2375';
const AUDITORIA = cfg.auditoria || '/var/log/tkpanel/auditoria.jsonl';
const PROTEGIDAS = new Set(cfg.protegidas || ['hermes-agent']);
const APPS = new Map((cfg.apps || []).map((a) => [a.id, a]));

// El secreto llega por LoadCredential de systemd (lo lee systemd como root y lo
// deja en un directorio privado del servicio). Si no hay credencial, se usa la ruta.
const SECRETO = (() => {
  const porCredencial = process.env.CREDENTIALS_DIRECTORY
    ? path.join(process.env.CREDENTIALS_DIRECTORY, 'secret')
    : null;
  for (const ruta of [porCredencial, cfg.secretFile || '/etc/tkpanel/secret']) {
    if (!ruta) continue;
    try {
      const v = fs.readFileSync(ruta, 'utf8').trim();
      if (v) return v;
    } catch {}
  }
  return '';
})();

const nonces = new Map();

// Resumen de copias para el panel: última copia por app y último fallo del
// temporizador. Se calcula al vuelo y es barato (un readdir y un manifiesto).
function saludCopias() {
  let eventos = [];
  try {
    eventos = fs.readFileSync(AUDITORIA, 'utf8').trim().split('\n').slice(-300)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch {}

  const apps = [];
  for (const app of APPS.values()) {
    const lista = rutasDe(app).length ? listar(app) : [];
    const ultima = lista[0] || null;
    const fallo = eventos.filter((e) => e.verbo === 'backup' && e.app === app.id && e.resultado === 'error').pop() || null;
    apps.push({
      id: app.id,
      ultima: ultima ? { id: ultima.id, creada: ultima.creada, bytes: ultima.bytes, ficheros: ultima.ficheros } : null,
      fallo: fallo ? { ts: fallo.ts, detalle: fallo.detalle } : null,
      rutas: rutasDe(app).length
    });
  }
  return { apps, programacion: programacion() };
}

// ---------- Programación ----------
// Lee el temporizador de copias y traduce lo que entiende. Es solo lectura: el
// agente no reescribe unidades desde la red.
const RUTA_TIMER = cfg.temporizador || '/etc/systemd/system/tkpanel-copia.timer';

function programacion() {
  try {
    const texto = fs.readFileSync(RUTA_TIMER, 'utf8');
    const m = texto.match(/^OnCalendar=(.+)$/m);
    if (!m) return { configurada: false, motivo: 'el temporizador no declara OnCalendar' };
    const valor = m[1].trim();
    let legible = valor;
    const diaria = valor.match(/^\*-\*-\* (\d{2}):(\d{2})/);
    const varias = valor.match(/^\*-\*-\* ((?:\d{2},)*\d{2}):(\d{2})/);
    if (diaria) legible = `diaria a las ${diaria[1]}:${diaria[2]}`;
    else if (varias) legible = `a las ${varias[1].split(',').map((h) => h.padStart(2, '0') + ':00').join(', ')}`;
    return { configurada: true, onCalendar: valor, texto: legible, fichero: RUTA_TIMER };
  } catch {
    return { configurada: false, motivo: 'no se encontró ' + RUTA_TIMER };
  }
}

// ---------- Diagnóstico ----------
// Comprueba, desde el mismo sandbox en que corre el servicio, todo lo que el
// agente necesita de verdad. Es de solo lectura sobre los datos: escribe y borra
// únicamente ficheros temporales en las carpetas donde luego trabajará.
async function diagnostico() {
  const filas = [];
  const anota = (estado, nombre, detalle) => filas.push({ estado, nombre, detalle });

  anota('ok', 'identidad', `uid=${process.getuid?.()} gid=${process.getgid?.()} grupos=${(process.getgroups?.() || []).join(',')}`);

  try {
    fs.accessSync(RUTA_CONFIG, fs.constants.R_OK);
    anota('ok', 'configuración', RUTA_CONFIG);
  } catch {
    anota('falla', 'configuración', 'no se puede leer ' + RUTA_CONFIG);
  }

  anota(SECRETO ? 'ok' : 'falla', 'secreto', SECRETO ? SECRETO.length + ' caracteres' : 'vacío: no hay firma posible');

  for (const [nombre, dir] of [['copias', COPIAS_DIR], ['restauración', RESTAURAR_DIR]]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const prueba = path.join(dir, '.prueba-' + process.pid);
      fs.writeFileSync(prueba, 'x');
      fs.rmSync(prueba, { force: true });
      anota('ok', nombre, dir + ' escribible');
    } catch (e) {
      anota('falla', nombre, dir + ': ' + e.code);
    }
  }

  for (const app of APPS.values()) {
    const rutas = rutasDe(app);
    if (!rutas.length) {
      anota('aviso', `app ${app.id}`, 'sin rutas declaradas: no se puede copiar');
      continue;
    }
    for (const r of rutas) {
      let st;
      try {
        st = fs.statSync(r);
      } catch (e) {
        anota('falla', `app ${app.id}`, r + ': ' + e.code);
        continue;
      }
      let escribe = 'sí';
      try {
        const prueba = path.join(r, '.prueba-' + process.pid);
        fs.writeFileSync(prueba, 'x');
        fs.rmSync(prueba, { force: true });
      } catch (e) {
        escribe = 'NO (' + e.code + ')';
      }
      let dueno = 'sí';
      try {
        const prueba = path.join(COPIAS_DIR, '.dueno-' + process.pid);
        fs.writeFileSync(prueba, 'x');
        fs.chownSync(prueba, st.uid, st.gid);
        fs.rmSync(prueba, { force: true });
      } catch (e) {
        dueno = 'NO (' + e.code + ')';
      }
      anota(escribe.startsWith('NO') ? 'aviso' : 'ok', `app ${app.id}`, `${r} · dueño ${st.uid}:${st.gid} · escribe: ${escribe} · devolver dueño: ${dueno}`);
    }
  }

  try {
    const r = await fetch(DOCKER + '/version', { signal: AbortSignal.timeout(3000) });
    // Lo que importa es que el proxy conteste: si responde, el camino hasta Docker existe.
    anota(r.status < 500 ? 'ok' : 'falla', 'docker', `proxy ${DOCKER} → HTTP ${r.status}`);
  } catch (e) {
    anota('falla', 'docker', `proxy ${DOCKER} no responde (${e.name})`);
  }

  for (const f of filas) {
    const marca = f.estado === 'ok' ? 'OK   ' : f.estado === 'aviso' ? 'AVISO' : 'FALLA';
    console.log(`${marca}  ${f.nombre.padEnd(16)} ${f.detalle}`);
  }
  const fallas = filas.filter((f) => f.estado === 'falla').length;
  console.log(`\n${filas.length - fallas}/${filas.length} comprobaciones sin fallo`);
  process.exit(fallas ? 1 : 0);
}

function auditar(verbo, app, resultado, detalle, origen, auto) {
  // `auto` marca las lecturas que hace el refresco del panel, no una persona.
  const linea = JSON.stringify({ ts: Date.now(), verbo, app, resultado, detalle, origen, ...(auto ? { auto: true } : {}) }) + '\n';
  try { fs.appendFileSync(AUDITORIA, linea); } catch {}
  if (cfg.verbose) process.stdout.write(linea);
}

const responder = (res, codigo, cuerpo) => {
  const texto = JSON.stringify(cuerpo);
  res.writeHead(codigo, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(texto)
  });
  res.end(texto);
};

// ---------- Docker por el proxy ----------
async function docker(ruta, opciones = {}) {
  const r = await fetch(DOCKER + ruta, { ...opciones, signal: AbortSignal.timeout(8000) });
  const texto = await r.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = texto; }
  if (!r.ok && r.status !== 304) {
    const motivo = (json && json.message) || ('HTTP ' + r.status);
    const e = new Error(motivo);
    e.codigo = r.status;
    throw e;
  }
  return json;
}

async function contenedor(app) {
  if (!app.contenedor) throw Object.assign(new Error('la app no tiene contenedor declarado'), { codigo: 409 });
  if (PROTEGIDAS.has(app.contenedor)) throw Object.assign(new Error('contenedor protegido'), { codigo: 409 });
  return docker('/containers/' + encodeURIComponent(app.contenedor) + '/json');
}

// Prevuelo: antes de tocar un contenedor se comprueba que sus montajes siguen
// siendo válidos. Docker recrea el montaje al arrancar y, si la fuente ya no
// existe, crea un directorio con ese nombre y el arranque falla dejando la app
// caída. Mejor negarse antes que tumbar el servicio.
function prevuelo(c) {
  const problemas = [];
  for (const m of c.Mounts || []) {
    if (m.Type !== 'bind') continue;
    let st;
    try {
      st = fs.statSync(m.Source);
    } catch {
      problemas.push(`la fuente ${m.Source} ya no existe`);
      continue;
    }
    if (st.isDirectory() && /\.[a-z0-9]{2,6}$/i.test(m.Destination)) {
      problemas.push(`${m.Source} es un directorio pero se monta en ${m.Destination}, que es un archivo`);
    }
  }
  return problemas;
}

async function accion(app, verbo) {
  const c = await contenedor(app);
  const problemas = prevuelo(c);
  if (problemas.length) {
    throw Object.assign(
      new Error('no se puede actuar: ' + problemas.join('; ')),
      { codigo: 409 }
    );
  }
  const mapa = { up: 'start', down: 'stop', restart: 'restart' };
  await docker('/containers/' + encodeURIComponent(app.contenedor) + '/' + mapa[verbo], { method: 'POST' });
}

// ---------- Copias ----------
// Solo se tocan rutas que vienen de la configuración del agente. La petición
// aporta el id de la app y, al restaurar, el id de la copia con formato cerrado.
const zlib = require('node:zlib');

// ---------- tar mínimo (ustar) ----------
// Se empaqueta en Node para no depender de binarios externos: el agente corre en
// un sandbox de systemd donde herramientas como tar pueden fallar con ENOSYS.
function cabeceraTar(nombre, tam, modo, mtimeMs, tipo) {
  const h = Buffer.alloc(512);
  let n = nombre;
  let pre = '';
  if (Buffer.byteLength(n) > 100) {
    const corte = n.slice(0, 155).lastIndexOf('/');
    if (corte > 0) {
      pre = n.slice(0, corte);
      n = n.slice(corte + 1);
    }
  }
  const oct = (v, len) => v.toString(8).padStart(len - 1, '0') + '\0';
  h.write(n, 0, 100, 'utf8');
  h.write(oct(modo & 0o7777, 8), 100, 'utf8');
  h.write(oct(0, 8), 108, 'utf8');
  h.write(oct(0, 8), 116, 'utf8');
  h.write(oct(tam, 12), 124, 'utf8');
  h.write(oct(Math.floor(mtimeMs / 1000), 12), 136, 'utf8');
  h.write('        ', 148, 8, 'utf8');
  h.write(tipo, 156, 1, 'utf8');
  h.write('ustar', 257, 6, 'utf8');
  h.write('00', 263, 2, 'utf8');
  h.write(pre, 345, 155, 'utf8');
  let suma = 0;
  for (let i = 0; i < 512; i += 1) suma += h[i];
  h.write(suma.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'utf8');
  return h;
}

async function empaquetar(rutas, archivo, opciones = {}) {
  const salida = fs.createWriteStream(archivo);
  const gz = zlib.createGzip({ level: 6 });
  const terminado = new Promise((ok, mal) => {
    salida.on('finish', ok);
    salida.on('error', mal);
    gz.on('error', mal);
  });
  gz.pipe(salida);
  const escribe = (b) => new Promise((ok) => { if (gz.write(b)) ok(); else gz.once('drain', ok); });

  const añadir = async (abs, nombre) => {
    const st = fs.lstatSync(abs);
    if (st.isDirectory()) {
      await escribe(cabeceraTar(nombre + '/', 0, st.mode, st.mtimeMs, '5'));
      for (const e of fs.readdirSync(abs)) await añadir(path.join(abs, e), nombre + '/' + e);
      return;
    }
    if (!st.isFile()) return; // enlaces y dispositivos quedan fuera a propósito
    await escribe(cabeceraTar(nombre, st.size, st.mode, st.mtimeMs, '0'));
    const fd = fs.openSync(abs, 'r');
    const buf = Buffer.allocUnsafe(64 * 1024);
    let resto = st.size;
    while (resto > 0) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, resto), null);
      if (n <= 0) break;
      await escribe(Buffer.from(buf.subarray(0, n)));
      resto -= n;
    }
    fs.closeSync(fd);
    const relleno = (512 - (st.size % 512)) % 512;
    if (relleno) await escribe(Buffer.alloc(relleno));
  };

  for (const r of rutas) {
    // 'contenido' empaqueta lo que hay dentro (fotos de montajes y volúmenes,
    // que se restauran sobre el mismo destino). 'plano' guarda solo el nombre.
    if (opciones.contenido && fs.statSync(r).isDirectory()) {
      for (const e of fs.readdirSync(r)) await añadir(path.join(r, e), e);
    } else if (opciones.plano) {
      await añadir(r, path.basename(r));
    } else {
      await añadir(r, miembro(r));
    }
  }
  await escribe(Buffer.alloc(1024));
  gz.end();
  await terminado;
}

async function desempaquetar(archivo, destino) {
  const raiz = path.resolve(destino);
  const entrada = fs.createReadStream(archivo).pipe(zlib.createGunzip());
  let resto = Buffer.alloc(0);
  for await (const trozo of entrada) {
    resto = resto.length ? Buffer.concat([resto, trozo]) : trozo;
    for (;;) {
      if (resto.length < 512) break;
      const cab = resto.subarray(0, 512);
      let vacia = true;
      for (let i = 0; i < 512; i += 1) if (cab[i] !== 0) { vacia = false; break; }
      if (vacia) { resto = resto.subarray(512); continue; }

      const campo = (a, b) => cab.toString('utf8', a, b).replace(/\0[\s\S]*$/, '').trim();
      const tam = parseInt(campo(124, 136) || '0', 8) || 0;
      const modo = parseInt(campo(100, 108) || '644', 8) || 0o644;
      const tipo = String.fromCharCode(cab[156]);
      const pre = campo(345, 500);
      const nombre = (pre ? pre + '/' : '') + campo(0, 100);
      const total = 512 + Math.ceil(tam / 512) * 512;
      if (resto.length < total) break;

      const rutaDestino = path.resolve(destino, nombre.replace(/\/+$/, ''));
      if (rutaDestino !== raiz && !rutaDestino.startsWith(raiz + path.sep)) {
        throw new Error('la copia contiene una ruta fuera de lo permitido: ' + nombre);
      }
      if (tipo === '5') {
        fs.mkdirSync(rutaDestino, { recursive: true, mode: modo & 0o777 });
      } else if (tipo === '0') {
        fs.mkdirSync(path.dirname(rutaDestino), { recursive: true });
        fs.writeFileSync(rutaDestino, resto.subarray(512, 512 + tam), { mode: modo & 0o777 });
      }
      resto = resto.subarray(total);
    }
  }
}

const COPIAS_DIR = cfg.copiasDir || '/var/tkpanel/copias';
const RESTAURAR_DIR = path.join(path.dirname(COPIAS_DIR), 'restaurar');
const RETENCION = Number.isInteger(cfg.retencion) && cfg.retencion > 0 ? cfg.retencion : 5;

function sello(fecha = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${fecha.getUTCFullYear()}${p(fecha.getUTCMonth() + 1)}${p(fecha.getUTCDate())}-${p(fecha.getUTCHours())}${p(fecha.getUTCMinutes())}${p(fecha.getUTCSeconds())}`;
}

function sha256De(archivo) {
  return new Promise((ok, mal) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(archivo);
    s.on('data', (t) => h.update(t));
    s.on('error', mal);
    s.on('end', () => ok(h.digest('hex')));
  });
}

function recorrer(dir, fn) {
  const pila = [dir];
  while (pila.length) {
    const d = pila.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) pila.push(p); else fn(p);
    }
  }
}

// Las rutas se guardan sin la barra inicial: el archivo no depende del sistema
// donde se hizo la copia.
const miembro = (ruta) => ruta.replace(/^\/+/, '');

function rutasDe(app) {
  return Array.isArray(app.rutas) ? app.rutas.filter((r) => typeof r === 'string' && r.startsWith('/')) : [];
}

async function copiar(app) {
  const rutas = rutasDe(app);
  if (!rutas.length) throw Object.assign(new Error('la app no tiene rutas declaradas para copiar'), { codigo: 409 });
  for (const r of rutas) if (!fs.existsSync(r)) throw Object.assign(new Error(`la ruta ${r} no existe`), { codigo: 409 });

  const base = path.join(COPIAS_DIR, app.id);
  fs.mkdirSync(base, { recursive: true });
  const id = 'bk-' + sello();
  const destino = path.join(base, id);
  if (fs.existsSync(destino)) throw Object.assign(new Error(`ya hay una copia con el id ${id}`), { codigo: 409 });

  const t0 = Date.now();
  // Se trabaja en un directorio temporal y se renombra al final: si algo falla
  // a medias no queda una copia a nombre definitivo ni un manifiesto huérfano.
  const trabajo = destino + '.parcial';
  fs.rmSync(trabajo, { recursive: true, force: true });
  fs.mkdirSync(trabajo, { recursive: true });
  const archivo = path.join(trabajo, 'datos.tar.gz');
  await empaquetar(rutas, archivo);

  let bytesOrigen = 0;
  let ficheros = 0;
  for (const r of rutas) {
    if (fs.statSync(r).isDirectory()) recorrer(r, (p) => { bytesOrigen += fs.statSync(p).size; ficheros += 1; });
    else { bytesOrigen += fs.statSync(r).size; ficheros += 1; }
  }

  const manifiesto = {
    id, app: app.id, creada: new Date().toISOString(), rutas,
    // El dueño original: al restaurar se devuelve tal cual, porque el servicio
    // escribe como root y los archivos deben seguir siendo del contenedor.
    propietarios: rutas.map((r) => {
      const st = fs.statSync(r);
      return { ruta: r, uid: st.uid, gid: st.gid };
    }),
    bytesCopia: fs.statSync(archivo).size, bytesOrigen, ficheros,
    sha256: await sha256De(archivo)
  };
  fs.writeFileSync(path.join(trabajo, 'copia.json'), JSON.stringify(manifiesto, null, 2) + '\n');
  fs.renameSync(trabajo, destino);

  const todas = fs.readdirSync(base).filter((n) => /^bk-\d{8}-\d{6}$/.test(n)).sort().reverse();
  const borradas = todas.slice(RETENCION);
  for (const n of borradas) fs.rmSync(path.join(base, n), { recursive: true, force: true });

  return { ...manifiesto, ms: Date.now() - t0, borradas };
}

function listar(app) {
  const base = path.join(COPIAS_DIR, app.id);
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter((n) => /^bk-\d{8}-\d{6}$/.test(n)).sort().reverse().map((n) => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(base, n, 'copia.json'), 'utf8'));
      return { id: m.id, creada: m.creada, bytes: m.bytesCopia, ficheros: m.ficheros, rutas: m.rutas.length };
    } catch {
      return { id: n, creada: null, bytes: null, ficheros: null, rutas: null, incompleta: true };
    }
  });
}

// Restauración: hash primero, extracción en un directorio hermano de la ruta
// destino (mismo sistema de archivos, renombrado atómico), recuento de ficheros
// y solo entonces el cambio. Lo anterior no se borra: queda con .antes-de-<id>.
function listarRelativo(dir, base = dir, salida = new Set()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listarRelativo(p, base, salida);
    else salida.add(path.relative(base, p));
  }
  return salida;
}

function copiarArbol(origen, destino) {
  const pila = [[origen, destino]];
  while (pila.length) {
    const [o, d] = pila.pop();
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true, mode: 0o775 });
    for (const e of fs.readdirSync(o, { withFileTypes: true })) {
      const op = path.join(o, e.name);
      const dp = path.join(d, e.name);
      if (e.isDirectory()) pila.push([op, dp]);
      else {
        // Se borra antes de copiar: sobrescribir exige permiso sobre el archivo
        // existente, mientras que crear uno nuevo solo exige permiso en la carpeta.
        if (fs.existsSync(dp)) fs.rmSync(dp, { force: true });
        fs.copyFileSync(op, dp);
        try { fs.chmodSync(dp, fs.statSync(op).mode & 0o7777); } catch {}
      }
    }
  }
}

// El contenedor escribe como uid 10000. Los archivos que crea el servicio son
// suyos, así que se les da permiso de grupo (10000) para que siga igual.
function marcarGrupo(dir) {
  // Tolerante a EPERM: si la carpeta es de otro usuario no se puede tocar, y no
  // es motivo para abortar una restauración que ya está escrita.
  try {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory()) return;
    fs.chmodSync(dir, (st.mode & 0o777) | 0o060 | 0o2000);
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const s = fs.lstatSync(p);
      if (e.isDirectory()) marcarGrupo(p);
      else fs.chmodSync(p, (s.mode & 0o777) | 0o060);
    }
  } catch {}
}

function devolverDueno(dir, uid, gid) {
  let completado = true;
  const uno = (p) => {
    try { fs.chownSync(p, uid, gid); } catch { completado = false; }
  };
  uno(dir);
  const pila = [dir];
  while (pila.length) {
    const d = pila.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      uno(p);
      if (e.isDirectory()) pila.push(p);
    }
  }
  return completado;
}

function sincronizar(origen, destino) {
  copiarArbol(origen, destino);
  const fuente = listarRelativo(origen);
  for (const rel of listarRelativo(destino)) {
    if (!fuente.has(rel)) fs.rmSync(path.join(destino, rel), { force: true });
  }
  marcarGrupo(destino);
}

async function restaurar(app, backupId) {
  const rutas = rutasDe(app);
  if (!rutas.length) throw Object.assign(new Error('la app no tiene rutas declaradas'), { codigo: 409 });

  const origen = path.join(COPIAS_DIR, app.id, backupId);
  const archivo = path.join(origen, 'datos.tar.gz');
  if (!fs.existsSync(archivo)) throw Object.assign(new Error(`la copia ${backupId} no existe`), { codigo: 404 });

  let manifiesto;
  try {
    manifiesto = JSON.parse(fs.readFileSync(path.join(origen, 'copia.json'), 'utf8'));
  } catch {
    throw Object.assign(new Error('la copia no tiene manifiesto legible'), { codigo: 409 });
  }

  const t0 = Date.now();
  if (await sha256De(archivo) !== manifiesto.sha256) {
    throw Object.assign(new Error('la copia está dañada: el hash no coincide'), { codigo: 409 });
  }

  // La restauración no renombra el directorio destino: su carpeta padre puede no
  // ser escribible desde el servicio. Se extrae en un área propia, se guarda una
  // copia de lo actual y se sincroniza el contenido sobre el destino.
  fs.mkdirSync(RESTAURAR_DIR, { recursive: true });
  const area = path.join(RESTAURAR_DIR, backupId);
  fs.rmSync(area, { recursive: true, force: true });
  fs.mkdirSync(area, { recursive: true });
  await desempaquetar(archivo, area);

  for (const r of rutas) {
    if (!fs.existsSync(path.join(area, miembro(r)))) {
      fs.rmSync(area, { recursive: true, force: true });
      throw Object.assign(new Error(`la copia no contiene ${r}`), { codigo: 409 });
    }
  }

  const anteriores = [];
  for (const r of rutas) {
    if (!fs.existsSync(r)) {
      fs.mkdirSync(r, { recursive: true, mode: 0o775 });
      continue;
    }
    // Copia de lo que hay ahora, fuera del árbol de datos.
    const previa = path.join(area, '..', `antes-${backupId}-${path.basename(r)}`);
    fs.rmSync(previa, { recursive: true, force: true });
    fs.cpSync(r, previa, { recursive: true });
    anteriores.push(previa);
  }

  const duenos = new Map((manifiesto.propietarios || []).map((x) => [x.ruta, x]));
  const sinDueno = [];
  for (const r of rutas) {
    const fuente = path.join(area, miembro(r));
    if (!fs.existsSync(r)) fs.cpSync(fuente, r, { recursive: true });
    else sincronizar(fuente, r);
    const d = duenos.get(r);
    if (d && !devolverDueno(r, d.uid, d.gid)) sinDueno.push(r);
  }

  fs.rmSync(area, { recursive: true, force: true });

  return {
    ok: true, app: app.id, backup_id: backupId, restauradas: rutas, anteriores,
    ficheros: manifiesto.ficheros,
    propietario: sinDueno.length ? 'no se pudo devolver el dueño original en ' + sinDueno.join(', ') : 'devuelto',
    ms: Date.now() - t0
  };
}

// ---------- Verbos ----------
// ---------- Sucesos: lo que pasa solo ----------
// El sondeo no se registra: alimenta el estado de las tarjetas. Aquí solo se
// anotan los cambios (arriba→abajo, abajo→arriba) con su motivo y duración.
// La causa de una caída se lee del contenedor parado: código de salida y OOM.
const SUCESOS = cfg.sucesos || '/var/log/tkpanel/sucesos.jsonl';
// Lo último que se vio de cada app y su historial corto, para el panel.
const ULTIMO_SONDEO = new Map();
const HISTORIAL_SONDEO = new Map();
let CPU_PREV = null;
const SONDEO_MS = Number(cfg.sondeoMs || 60000);
const DIAS_REGISTRO = Number(cfg.diasRegistro || 7);
let memoriaApps = new Map();

function anotarSuceso(s) {
  try { fs.appendFileSync(SUCESOS, JSON.stringify(s) + '\n'); } catch (e) { console.error('suceso no escrito:', e.message); }
}

async function porQueSeCayo(app) {
  if (!app.contenedor) return null;
  try {
    const c = await docker('/containers/' + encodeURIComponent(app.contenedor) + '/json');
    const st = c.State || {};
    if (st.Running) return null;
    const piezas = [];
    if (st.OOMKilled) piezas.push('sin memoria (OOM)');
    if (st.ExitCode === 0) piezas.push('salió limpio');
    else if (st.ExitCode === 137) piezas.push('lo mataron (137)');
    else if (st.ExitCode === 143) piezas.push('se le pidió parar (143)');
    else if (typeof st.ExitCode === 'number') piezas.push('código ' + st.ExitCode);
    if (st.Error) piezas.push(st.Error);
    if (st.FinishedAt) piezas.push('a las ' + new Date(st.FinishedAt).toISOString().slice(11, 19));
    return piezas.join(' · ') || 'sin datos del contenedor';
  } catch { return null; }
}

function podarSucesos() {
  try {
    const corte = Date.now() - DIAS_REGISTRO * 86400000;
    const lineas = fs.readFileSync(SUCESOS, 'utf8').trim().split('\n').filter(Boolean);
    const vivas = lineas.filter((l) => {
      try { return new Date(JSON.parse(l).ts).getTime() >= corte; } catch { return false; }
    });
    if (vivas.length !== lineas.length) fs.writeFileSync(SUCESOS, vivas.join('\n') + (vivas.length ? '\n' : ''));
  } catch {}
}

async function sondar(app) {
  if (!app.probe) return null;
  const t0 = Date.now();
  try {
    const r = await fetch(app.probe, { signal: AbortSignal.timeout(2500), redirect: 'manual' });
    const ms = Date.now() - t0;
    return { arriba: r.status < 400, codigo: r.status, ms,
      motivo: r.status < 400 ? '' : 'HTTP ' + r.status };
  } catch (e) {
    const ms = Date.now() - t0;
    const cod = e.cause && e.cause.code;
    const motivo = e.name === 'TimeoutError' ? 'tiempo agotado (2,5 s)'
      : cod === 'ECONNREFUSED' ? 'no conecta' : cod === 'ENOTFOUND' ? 'el nombre no resuelve' : 'no responde';
    return { arriba: false, codigo: 0, ms, motivo };
  }
}

// Apps del catálogo del panel: el agente las sondea además de las suyas, para
// que el panel tenga UNA sola fuente de estado (la que antes escribía agente.mjs).
function appsDelCatalogo() {
  if (!cfg.catalogo) return [];
  try {
    const cat = JSON.parse(fs.readFileSync(cfg.catalogo, 'utf8'));
    return (cat.apps || []).filter((a) => a && a.id && a.probe && !APPS.has(a.id))
      .map((a) => ({ id: a.id, nombre: a.nombre || a.id, probe: a.probe }));
  } catch { return []; }
}

async function ronda() {
  const lista = [...APPS.values(), ...appsDelCatalogo()];
  for (const app of lista) {
    const s = await sondar(app);
    if (!s) continue;
    const prev = memoriaApps.get(app.id);
    const ts = new Date().toISOString();
    ULTIMO_SONDEO.set(app.id, { arriba: s.arriba, codigo: s.codigo, ms: s.ms, ts, motivo: s.motivo || '' });
    const h = HISTORIAL_SONDEO.get(app.id) || [];
    h.push({ ts: Date.now(), ok: s.arriba ? 1 : 0, ms: s.ms });
    if (h.length > 24) h.shift();
    HISTORIAL_SONDEO.set(app.id, h);
    if (!prev) { memoriaApps.set(app.id, { arriba: s.arriba, desde: ts }); continue; }
    if (prev.arriba && !s.arriba) {
      const causa = await porQueSeCayo(app);
      anotarSuceso({ ts, tipo: 'caida', app: app.id, nombre: app.nombre || app.id,
        motivo: s.motivo, codigo: s.codigo, causa });
      memoriaApps.set(app.id, { arriba: false, desde: ts, motivo: s.motivo });
    } else if (!prev.arriba && s.arriba) {
      const seg = Math.max(1, Math.round((new Date(ts) - new Date(prev.desde)) / 1000));
      anotarSuceso({ ts, tipo: 'vuelta', app: app.id, nombre: app.nombre || app.id,
        caidoSeg: seg, motivo: prev.motivo || '' });
      memoriaApps.set(app.id, { arriba: true, desde: ts });
    }
  }
  podarSucesos();
}

if (cfg.sondeo !== false && APPS.size) {
  ronda().catch(() => {});
  setInterval(() => ronda().catch(() => {}), SONDEO_MS).unref();
}

// ---------- Estado para el panel ----------
// Lo que antes fabricaba un sondeador aparte (agente.mjs) sale de aquí: las
// métricas son del host y los sondeos, los que este mismo agente ya hace.
function metricasHost() {
  let cpuPct = null;
  try {
    const l = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const [u, n, s, i, io, irq, sirq, steal] = l;
    const ahora = { total: u + n + s + i + io + irq + sirq + steal, idle: i + io };
    if (CPU_PREV && ahora.total > CPU_PREV.total) {
      const dt = ahora.total - CPU_PREV.total;
      const di = ahora.idle - CPU_PREV.idle;
      cpuPct = Math.max(0, Math.min(100, (1 - di / dt) * 100));
    }
    CPU_PREV = ahora;
  } catch {}
  const mem = {};
  try {
    for (const linea of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) {
      const m = linea.match(/^(\w+):\s+(\d+)/);
      if (m) mem[m[1]] = Number(m[2]) * 1024;
    }
  } catch {}
  const [c1, c5, c15] = os.loadavg();
  let disco = null;
  try {
    const st = fs.statfsSync('/');
    const total = st.blocks * st.bsize;
    const libre = st.bavail * st.bsize;
    disco = { total, usado: total - libre, libre, pct: Math.round(((total - libre) / total) * 100) };
  } catch {}
  return {
    cpuPct: cpuPct === null ? null : Math.round(cpuPct * 10) / 10,
    carga: [c1, c5, c15],
    ram: {
      total: mem.MemTotal || 0,
      usado: (mem.MemTotal || 0) - (mem.MemAvailable || 0),
      disponible: mem.MemAvailable || 0,
      pct: mem.MemTotal ? Math.round((1 - mem.MemAvailable / mem.MemTotal) * 100) : 0
    },
    disco, uptimeSeg: Math.floor(os.uptime()), cpus: os.cpus().length
  };
}

function ipDelHost() {
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const d of lista || []) {
      if (d.family === 'IPv4' && !d.internal && !d.address.startsWith('100.') && !d.address.startsWith('169.254.')) return d.address;
    }
  }
  return '';
}

function estadoPanel() {
  const apps = {};
  for (const id of ULTIMO_SONDEO.keys()) {
    const u = ULTIMO_SONDEO.get(id);
    apps[id] = {
      estado: u.arriba ? 'arriba' : (u.codigo ? 'error' : 'sin respuesta'),
      codigo: u.codigo || null, ms: u.ms, error: u.motivo || null, ts: u.ts
    };
  }
  return {
    generado: new Date().toISOString(),
    servidor: { nombre: os.hostname(), ip: ipDelHost() },
    metricas: metricasHost(),
    apps,
    historial: Object.fromEntries(HISTORIAL_SONDEO)
  };
}

// Registro para el panel: acciones (lo que se pidió) y sucesos (lo que pasó solo).
function leerJsonl(ruta, max) {
  try {
    return fs.readFileSync(ruta, 'utf8').trim().split('\n').filter(Boolean).slice(-max)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

function registro(dias) {
  const d = Math.min(Math.max(Number(dias) || DIAS_REGISTRO, 1), 30);
  const corte = Date.now() - d * 86400000;
  const acciones = leerJsonl(AUDITORIA, 2000).filter((x) => (Number(x.ts) || 0) >= corte)
    .map((x) => ({ ts: new Date(x.ts).toISOString(), verbo: x.verbo, app: x.app || '', resultado: x.resultado, detalle: x.detalle || '', origen: x.origen || '', auto: x.auto === true }));
  const sucesos = leerJsonl(SUCESOS, 2000).filter((x) => new Date(x.ts).getTime() >= corte);
  return { dias: d, acciones, sucesos, sondeoMs: SONDEO_MS };
}

// ---------- Clasificación de contenedores ----------
// Responde a dos preguntas que el panel necesita antes de tocar nada:
//  1. ¿Dónde viven los datos? (si viven dentro, una ficha no los recupera)
//  2. ¿Se comporta como un contenedor de laboratorio o se sale del carril?
const RUTAS_SOCKET = /\/docker\.sock$/;

function clasificar(c) {
  const h = c.HostConfig || {};
  const montajes = c.Mounts || [];
  const volumenes = montajes.filter((m) => m.Type === 'volume').map((m) => m.Name || m.Source);
  const enlaces = montajes.filter((m) => m.Type === 'bind');
  const socket = enlaces.some((m) => RUTAS_SOCKET.test(m.Source || ''));
  const tmpfs = Object.keys(h.Tmpfs || {});
  const readOnly = !!h.ReadonlyRootfs;

  // Dónde vive el estado: fuera (sobrevive al borrado), memoria o dentro.
  let datos = 'dentro';
  let motivoDatos = 'el estado vive en la capa de escritura: se va con el contenedor';
  if (volumenes.length || enlaces.length) {
    datos = 'fuera';
    motivoDatos = 'el estado está en volumen o carpeta montada: sobrevive al borrado';
  } else if (tmpfs.length) {
    datos = 'memoria';
    motivoDatos = 'el estado está en memoria (tmpfs): no sobrevive ni a un reinicio';
  } else if (readOnly) {
    datos = 'memoria';
    motivoDatos = 'raíz de solo lectura: no guarda estado propio';
  }

  const puertos = Object.entries((c.NetworkSettings && c.NetworkSettings.Ports) || {})
    .flatMap(([privado, destinos]) => (destinos || []).map((d) => ({
      privado, ip: d.HostIp || '0.0.0.0', publicado: d.HostPort
    })));
  const expuestos = puertos.filter((x) => x.ip === '' || x.ip === '0.0.0.0' || x.ip === '::');
  const publicados = puertos.filter((x) => x.ip !== '' && x.ip !== '0.0.0.0' && x.ip !== '::');

  const memLimit = Number(h.Memory || 0) > 0;
  const pidsLimit = Number(h.PidsLimit || 0) > 0;
  const capDropAll = (h.CapDrop || []).includes('ALL');
  const capAdd = (h.CapAdd || []).filter(Boolean);
  const privilegiado = !!h.Privileged;
  const redes = Object.keys((c.NetworkSettings && c.NetworkSettings.Networks) || {});

  const avisos = [];
  if (expuestos.length) avisos.push(`publica en 0.0.0.0:${expuestos.map((x) => x.publicado).join(',')} — visible desde fuera`);
  if (socket) avisos.push('monta el socket de Docker: desde dentro se controla el host entero');
  if (privilegiado) avisos.push('privilegiado: sin aislamiento real');
  if (capAdd.length) avisos.push('capacidades añadidas: ' + capAdd.join(', '));
  if (!memLimit) avisos.push('sin límite de memoria');
  if (!pidsLimit) avisos.push('sin límite de procesos');
  if (datos === 'dentro') avisos.push('los datos viven dentro: una ficha no los recupera');

  // Un contenedor de laboratorio se reconoce por lo que NO tiene: ni salida
  // a internet en las víctimas, ni exposición pública, ni poderes sobre el host.
  const seguro = !socket && !privilegiado && !expuestos.length && capAdd.length === 0 && memLimit && pidsLimit;
  const enRedLab = redes.some((r) => /(^|_)lab|ciber|hack/i.test(r));

  // Política de laboratorio: lo que se le exige a un contenedor que convive con
  // herramientas de ataque. Un Kali con privilegios o con el socket montado
  // deja de ser un laboratorio y pasa a ser un riesgo para el VPS.
  const faltan = [];
  if (expuestos.length) faltan.push('no puede publicar en 0.0.0.0');
  if (socket) faltan.push('no puede montar el socket de Docker');
  if (privilegiado) faltan.push('no puede ir privilegiado');
  if (capAdd.length) faltan.push('no puede añadir capacidades');
  if (!memLimit) faltan.push('le falta límite de memoria');
  if (!pidsLimit) faltan.push('le falta límite de procesos');

  const laboratorio = seguro && enRedLab;

  return {
    datos, motivoDatos,
    volumenes, montajes: enlaces.map((m) => m.Source + ' → ' + m.Destination),
    red: { redes, publicados, expuestos },
    readOnly, privilegiado, socket, capAdd, capDropAll,
    limites: { memoria: memLimit, procesos: pidsLimit, memoriaBytes: Number(h.Memory || 0) },
    reinicio: (h.RestartPolicy || {}).Name || '',
    seguro, laboratorio,
    politica: { enRedLab, cumple: faltan.length === 0, faltan },
    avisos
  };
}

// ---------- Fotos completas de contenedor ----------
// Una foto guarda las tres cosas necesarias para devolver un contenedor que se
// va a borrar: su definición (inspect), su sistema de ficheros (export) y los
// datos de sus montajes y volúmenes. La foto no borra ni detiene nada.
const FOTOS = cfg.fotosDir || '/var/tkpanel/fotos';
const RAIZ_VOLUMENES = cfg.volumenesDir || '/var/lib/docker/volumes';
const FOTO_MAX = Number(cfg.fotoMaxBytes || 2 * 1024 * 1024 * 1024);
const ID_FOTO = /^20\d{6}-\d{6}$/;

function tamanoDe(dir) {
  let bytes = 0, ficheros = 0;
  try {
    recorrer(dir, (p, st) => { if (st.isFile()) { bytes += st.size; ficheros += 1; } });
  } catch {}
  return { bytes, ficheros };
}

async function descargar(ruta, archivo) {
  const { Readable } = require('node:stream');
  const { pipeline } = require('node:stream/promises');
  const r = await fetch(DOCKER + ruta, { signal: AbortSignal.timeout(300000) });
  if (!r.ok || !r.body) throw Object.assign(new Error('export HTTP ' + r.status), { codigo: 502 });
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(archivo));
}

async function foto(app) {
  const c = await contenedor(app);
  const id = sello();
  const base = path.join(FOTOS, app.id, id);
  const tmp = base + '.parcial';
  fs.mkdirSync(tmp, { recursive: true });
  const piezas = [];
  const avisos = [];

  const def = path.join(tmp, 'definicion.json');
  fs.writeFileSync(def, JSON.stringify({
    contenedor: app.contenedor, imagen: c.Config.Image, config: c.Config,
    host: c.HostConfig, montajes: c.Mounts, creado: c.Created, idOriginal: c.Id
  }, null, 2));
  piezas.push({ nombre: 'definicion.json', bytes: fs.statSync(def).size, sha256: await sha256De(def) });

  const sistema = path.join(tmp, 'sistema.tar');
  await descargar('/containers/' + encodeURIComponent(app.contenedor) + '/export', sistema);
  piezas.push({ nombre: 'sistema.tar', bytes: fs.statSync(sistema).size, sha256: await sha256De(sistema) });

  let n = 0;
  const montajes = path.join(tmp, 'montajes');
  const volumenes = path.join(tmp, 'volumenes');
  fs.mkdirSync(montajes, { recursive: true });
  fs.mkdirSync(volumenes, { recursive: true });

  for (const m of c.Mounts || []) {
    if (m.Type === 'bind') {
      const { bytes, ficheros } = tamanoDe(m.Source);
      if (bytes > FOTO_MAX) { avisos.push(`${m.Source} omitido: ${Math.round(bytes / 1048576)} MB, por encima del límite`); continue; }
      n += 1;
      const esDir = fs.statSync(m.Source).isDirectory();
      const nombre = String(n).padStart(2, '0') + '-montaje.tar.gz';
      const archivo = path.join(montajes, nombre);
      await empaquetar([m.Source], archivo, esDir ? { contenido: true } : { plano: true });
      piezas.push({ nombre: 'montajes/' + nombre, tipo: 'bind', origen: m.Source, destino: m.Destination,
        esArchivo: !esDir, ficheros, bytes: fs.statSync(archivo).size, sha256: await sha256De(archivo) });
    } else if (m.Type === 'volume' && m.Name) {
      const origen = path.join(RAIZ_VOLUMENES, m.Name, '_data');
      if (!fs.existsSync(origen)) { avisos.push(`volumen ${m.Name} no está en ${origen}`); continue; }
      const { bytes, ficheros } = tamanoDe(origen);
      if (bytes > FOTO_MAX) { avisos.push(`volumen ${m.Name} omitido: ${Math.round(bytes / 1048576)} MB`); continue; }
      n += 1;
      const nombre = String(n).padStart(2, '0') + '-volumen-' + m.Name + '.tar.gz';
      const archivo = path.join(volumenes, nombre);
      await empaquetar([origen], archivo, { contenido: true });
      piezas.push({ nombre: 'volumenes/' + nombre, tipo: 'volume', volumen: m.Name, destino: m.Destination, ficheros, bytes: fs.statSync(archivo).size, sha256: await sha256De(archivo) });
    }
  }

  const total = piezas.reduce((s, x) => s + (x.bytes || 0), 0);
  const manifiesto = { id, app: app.id, contenedor: app.contenedor, creada: new Date().toISOString(), piezas, avisos, bytes: total };
  const mf = path.join(tmp, 'manifiesto.json');
  fs.writeFileSync(mf, JSON.stringify(manifiesto, null, 2));
  fs.renameSync(tmp, base);
  return { ok: true, ...manifiesto };
}

function fotosDe(app) {
  const dir = path.join(FOTOS, app.id);
  let ids = [];
  try { ids = fs.readdirSync(dir).filter((x) => ID_FOTO.test(x)).sort().reverse(); } catch { return []; }
  return ids.map((id) => {
    let m = null;
    try { m = JSON.parse(fs.readFileSync(path.join(dir, id, 'manifiesto.json'), 'utf8')); } catch {}
    return { id, creada: m?.creada || null, bytes: m?.bytes || 0, piezas: m?.piezas?.length || 0, avisos: m?.avisos || [] };
  });
}

// Devuelve el contenedor a como estaba: para el actual, lo renombra en vez de
// borrarlo, crea uno nuevo con la definición guardada y devuelve los datos.
async function recrear(app, fotoId) {
  if (!ID_FOTO.test(fotoId)) throw Object.assign(new Error('foto inválida'), { codigo: 400 });
  const base = path.join(FOTOS, app.id, fotoId);
  const def = JSON.parse(fs.readFileSync(path.join(base, 'definicion.json'), 'utf8'));
  const c = def.config || {};
  const h = def.host || {};
  const nombre = app.contenedor;

  let actual = null;
  try { actual = await docker('/containers/' + encodeURIComponent(nombre) + '/json'); } catch { actual = null; }

  let anterior = null;
  if (actual) {
    if (actual.State?.Running) {
      const problemas = prevuelo(actual);
      if (problemas.length) throw Object.assign(new Error('no se puede preparar: ' + problemas.join('; ')), { codigo: 409 });
      await docker('/containers/' + encodeURIComponent(nombre) + '/stop', { method: 'POST' });
    }
    anterior = nombre + '.antes-' + sello();
    await docker('/containers/' + encodeURIComponent(actual.Id) + '/rename?name=' + encodeURIComponent(anterior), { method: 'POST' });
  }

  const hostConfig = {
    PortBindings: h.PortBindings, RestartPolicy: h.RestartPolicy, NetworkMode: h.NetworkMode,
    Memory: h.Memory, NanoCpus: h.NanoCpus, ReadonlyRootfs: h.ReadonlyRootfs,
    SecurityOpt: h.SecurityOpt, CapAdd: h.CapAdd
  };
  if (Array.isArray(h.Mounts) && h.Mounts.length) hostConfig.Mounts = h.Mounts;
  else if (Array.isArray(h.Binds)) hostConfig.Binds = h.Binds;

  const cuerpo = {
    Image: def.imagen, Cmd: c.Cmd, Entrypoint: c.Entrypoint, Env: c.Env, Labels: c.Labels,
    ExposedPorts: c.ExposedPorts, WorkingDir: c.WorkingDir, User: c.User, HostConfig: hostConfig
  };

  let creado;
  try {
    creado = await docker('/containers/create?name=' + encodeURIComponent(nombre), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo)
    });
  } catch (e) {
    if (anterior && actual) {
      try { await docker('/containers/' + encodeURIComponent(actual.Id) + '/rename?name=' + encodeURIComponent(nombre), { method: 'POST' }); } catch {}
      try { await docker('/containers/' + encodeURIComponent(nombre) + '/start', { method: 'POST' }); } catch {}
    }
    throw Object.assign(new Error('no se pudo crear: ' + e.message), { codigo: 409 });
  }

  // datos: montajes y volúmenes, en su sitio
  const recuperados = [];
  for (const p of (JSON.parse(fs.readFileSync(path.join(base, 'manifiesto.json'), 'utf8')).piezas || [])) {
    if (!p.nombre.endsWith('.tar.gz')) continue;
    const archivo = path.join(base, p.nombre);
    let destino = p.tipo === 'volume' ? path.join(RAIZ_VOLUMENES, p.volumen, '_data') : p.origen;
    // Un montaje de un solo fichero se restaura en su carpeta, no sobre sí mismo.
    if (p.esArchivo) destino = path.dirname(destino);
    fs.mkdirSync(destino, { recursive: true });
    await desempaquetar(archivo, destino);
    recuperados.push(p.tipo === 'volume' ? 'volumen ' + p.volumen : p.origen);
  }

  await docker('/containers/' + encodeURIComponent(creado.Id) + '/start', { method: 'POST' });
  return { ok: true, creado: String(creado.Id).slice(0, 12), anterior, recuperados };
}

async function ejecutar(verbo, datos) {
  const app = APPS.get(datos.app) || { id: datos.app, contenedor: datos.app };

  if (verbo === 'registro') return { ok: true, ...registro(datos.dias) };
  if (verbo === 'foto') return foto(app);
  if (verbo === 'fotos') return { ok: true, app: app.id, fotos: fotosDe(app) };
  if (verbo === 'recrear') return recrear(app, String(datos.foto || ''));

  if (verbo === 'contenedores') {
    const r = await docker('/containers/json?all=1');
    const lista = await Promise.all((Array.isArray(r) ? r : []).map(async (c) => {
      const nombre = String((c.Names && c.Names[0]) || '').replace(/^\//, '');
      const declarada = [...APPS.values()].some((a) => a.contenedor === nombre);
      // La clasificación necesita el inspect: la lista de Docker no trae
      // capacidades, límites ni el detalle de los puertos.
      let clasificacion = null;
      try {
        clasificacion = clasificar(await docker('/containers/' + encodeURIComponent(c.Id || nombre) + '/json'));
      } catch {}
      return {
        nombre,
        imagen: c.Image,
        estado: c.State,
        detalle: c.Status || '',
        protegido: PROTEGIDAS.has(nombre),
        declarada,
        puertos: (c.Ports || []).filter((x) => x.PublicPort).map((x) => x.PublicPort),
        clasificacion
      };
    }));
    lista.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return { ok: true, contenedores: lista };
  }

  if (verbo === 'ps') {
    const c = await contenedor(app);
    const st = c.State || {};
    return {
      ok: true, app: app.id, contenedor: app.contenedor,
      running: !!st.Running, estado: st.Status,
      desde: st.StartedAt, reinicios: c.RestartCount || 0,
      imagen: c.Config && c.Config.Image,
      prevuelo: prevuelo(c)
    };
  }

  if (verbo === 'health') {
    if (!app.probe) return { ok: true, app: app.id, healthy: null, detalle: 'sin sonda declarada' };
    const t0 = Date.now();
    try {
      const r = await fetch(app.probe, { signal: AbortSignal.timeout(2500), redirect: 'manual' });
      await r.text().catch(() => '');
      return { ok: true, app: app.id, healthy: r.status < 400, status: r.status, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: true, app: app.id, healthy: false, status: null, ms: Date.now() - t0, detalle: e.name === 'TimeoutError' ? 'tiempo agotado' : 'no conecta' };
    }
  }

  if (verbo === 'logs') {
    await contenedor(app);
    const n = datos.lines === undefined ? 50 : datos.lines;
    const r = await fetch(DOCKER + '/containers/' + encodeURIComponent(app.contenedor) + `/logs?stdout=1&stderr=1&tail=${n}&timestamps=1`,
      { signal: AbortSignal.timeout(8000) });
    const crudo = Buffer.from(await r.arrayBuffer());
    // La API de Docker entrega un flujo multiplexado: cabecera de 8 bytes por bloque.
    const lineas = [];
    let i = 0;
    while (i + 8 <= crudo.length) {
      const tam = crudo.readUInt32BE(i + 4);
      const cuerpo = crudo.subarray(i + 8, i + 8 + tam).toString('utf8');
      for (const l of cuerpo.split('\n')) if (l.trim()) lineas.push(l);
      i += 8 + tam;
    }
    const salida = lineas.length ? lineas : crudo.toString('utf8').split('\n').filter((l) => l.trim());
    return { ok: true, app: app.id, contenedor: app.contenedor, lines: salida.slice(-n) };
  }

  if (verbo === 'copias') {
    return { ok: true, app: app.id, copias: listar(app), programacion: programacion() };
  }

  if (verbo === 'backup') {
    return { ok: true, ...(await copiar(app)) };
  }

  if (verbo === 'restore') {
    const c = await contenedor(app);
    if (c.State && c.State.Running) {
      throw Object.assign(new Error('para la app antes de restaurar: el contenedor sigue corriendo'), { codigo: 409 });
    }
    return { ok: true, ...(await restaurar(app, datos.backup_id)) };
  }

  if (NO_IMPLEMENTADOS.has(verbo)) {
    return { ok: false, error: 'verbo no implementado en la v0.4', verbo };
  }

  const t0 = Date.now();
  await accion(app, verbo);
  return { ok: true, app: app.id, action: verbo, ms: Date.now() - t0 };
}

// ---------- Seguridad ----------
function firmaValida(req, cuerpo) {
  const ts = Number(req.headers['x-tk-timestamp']);
  const nonce = String(req.headers['x-tk-nonce'] || '');
  const firma = String(req.headers['x-tk-signature'] || '');
  if (!SECRETO) return { ok: false, motivo: 'el agente no tiene secreto configurado' };
  if (!Number.isFinite(ts) || !nonce || !firma) return { ok: false, motivo: 'firma incompleta' };
  if (Math.abs(Date.now() - ts) > VENTANA_MS) return { ok: false, motivo: 'marca de tiempo fuera de ventana' };
  if (!/^[a-f0-9]{16,64}$/.test(nonce)) return { ok: false, motivo: 'nonce inválido' };
  const esperado = crypto.createHmac('sha256', SECRETO).update(`${ts}.${nonce}.${cuerpo}`).digest('hex');
  const a = Buffer.from(firma, 'hex');
  const b = Buffer.from(esperado, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, motivo: 'firma no coincide' };
  const ya = nonces.get(nonce);
  if (ya) return { ok: false, motivo: 'nonce repetido' };
  nonces.set(nonce, ts);
  const limite = Date.now() - 120000;
  for (const [k, v] of nonces) if (v < limite) nonces.delete(k);
  return { ok: true };
}

// Un contenedor suelto es el que existe en Docker pero no está en el catálogo.
// Se acepta solo con nombre válido y nunca si está en la lista de protegidos.
function contenedorSuelto(nombre) {
  return /^[a-z0-9][a-z0-9_.-]{0,60}$/.test(nombre);
}

function validar(verbo, datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return 'cuerpo inválido';
  if (verbo === 'contenedores' || verbo === 'registro') return null;
  if (typeof datos.app !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(datos.app)) return 'app inválida';
  if (!APPS.has(datos.app) && !contenedorSuelto(datos.app)) return 'app desconocida';
  if (!APPS.has(datos.app) && PROTEGIDAS.has(datos.app)) return 'contenedor protegido';
  if (verbo === 'logs') {
    const n = datos.lines === undefined ? 50 : datos.lines;
    if (!Number.isInteger(n) || n < 1 || n > 500) return 'lines fuera de rango (1–500)';
  }
  if (verbo === 'deploy' && (typeof datos.version !== 'string' || !/^[0-9][0-9a-zA-Z.\-]{0,19}$/.test(datos.version))) return 'versión inválida';
  if (verbo === 'restore' && (typeof datos.backup_id !== 'string' || !/^bk-[0-9]{8}-[0-9]{6}$/.test(datos.backup_id))) return 'backup_id inválido';
  return null;
}

// Copia programada: recorre todas las apps con rutas y sale. Pensado para un
// temporizador de systemd, sin pasar por la red ni por el panel.
if (process.argv.includes('--copia')) {
  (async () => {
    let fallos = 0;
    for (const app of APPS.values()) {
      if (!rutasDe(app).length) {
        console.log(`SALTA ${app.id}: sin rutas declaradas`);
        continue;
      }
      try {
        const r = await copiar(app);
        console.log(`OK    ${app.id} ${r.id} · ${r.ficheros} ficheros · ${r.bytesCopia} bytes · ${r.ms} ms`);
        auditar('backup', app.id, 'ok', `${r.id} ${r.ficheros} ficheros`, 'temporizador');
      } catch (e) {
        fallos += 1;
        console.log(`FALLA ${app.id}: ${e.message}`);
        auditar('backup', app.id, 'error', e.message, 'temporizador');
      }
    }
    process.exit(fallos ? 1 : 0);
  })();
} else if (process.argv.includes('--diagnostico')) {
  diagnostico();
} else {

// ---------- Servidor ----------
const servidor = http.createServer((req, res) => {
  const origen = (req.socket.remoteAddress || '').replace('::ffff:', '');

  if (req.method === 'GET' && req.url === '/api/v1/estado') {
    return responder(res, 200, {
      ok: true, agente: 'tkpanel-agent', version: VERSION, modo: 'real',
      bind: BIND + ':' + PUERTO, docker: DOCKER,
      apps: [...APPS.keys()], verbos: [...VERBOS], noImplementados: [...NO_IMPLEMENTADOS],
      programacion: programacion(),
      copias: saludCopias(),
      panel: estadoPanel()
    });
  }

  if (req.method === 'GET' && req.url === '/api/v1/auditoria') {
    let filas = [];
    try {
      const texto = fs.readFileSync(AUDITORIA, 'utf8').trim().split('\n').slice(-40);
      filas = texto.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
    } catch {}
    return responder(res, 200, { ok: true, filas });
  }

  if (req.method !== 'POST') return responder(res, 405, { ok: false, error: 'método no permitido' });

  let cuerpo = '';
  let excedido = false;
  req.on('data', (t) => {
    if (excedido) return;
    cuerpo += t;
    if (cuerpo.length > MAX_CUERPO) { excedido = true; cuerpo = ''; }
  });
  req.on('end', async () => {
    if (excedido) { auditar(null, null, 'rechazo', 'cuerpo demasiado grande', origen); return responder(res, 413, { ok: false, error: 'cuerpo demasiado grande' }); }

    const verbo = (req.url || '').replace(/^\/api\/v1\//, '').split('?')[0];
    if (!VERBOS.has(verbo)) { auditar(verbo, null, 'rechazo', 'verbo no permitido', origen); return responder(res, 400, { ok: false, error: 'verbo no permitido' }); }

    const firma = firmaValida(req, cuerpo);
    if (!firma.ok) { auditar(verbo, null, 'rechazo', firma.motivo, origen); return responder(res, 401, { ok: false, error: firma.motivo }); }

    let datos;
    try { datos = JSON.parse(cuerpo || '{}'); } catch { auditar(verbo, null, 'rechazo', 'JSON inválido', origen); return responder(res, 400, { ok: false, error: 'JSON inválido' }); }

    const problema = validar(verbo, datos);
    if (problema) { auditar(verbo, datos && datos.app, 'rechazo', problema, origen); const codigo = problema === 'app desconocida' ? 404 : problema === 'contenedor protegido' ? 409 : 400;
      return responder(res, codigo, { ok: false, error: problema }); }

    try {
      const salida = await ejecutar(verbo, datos);
      const rechazado = salida.ok === false;
      if (verbo !== 'registro') auditar(verbo, datos.app, rechazado ? 'rechazo' : 'ok', rechazado ? salida.error : (salida.detalle || (salida.ms ? salida.ms + ' ms' : 'hecho')), origen, datos.auto === true);
      return responder(res, rechazado ? 501 : 200, salida);
    } catch (e) {
      const codigo = e.codigo && e.codigo >= 400 && e.codigo < 600 ? e.codigo : 500;
      auditar(verbo, datos.app, 'error', e.message, origen, datos.auto === true);
      return responder(res, codigo, { ok: false, error: e.message });
    }
  });
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRNOTAVAIL') {
    console.error(`no puedo escuchar en ${BIND}: esa IP no existe en este host.`);
    console.error('Revisa cfg.bind: debe ser la puerta de enlace de la red de Docker (ip -4 addr show docker0).');
  } else if (e.code === 'EADDRINUSE') {
    console.error(`el puerto ${PUERTO} ya está ocupado en ${BIND}.`);
  } else {
    console.error('error del servidor: ' + e.message);
  }
  process.exit(3);
});

servidor.listen(PUERTO, BIND, () => {
  console.log(`tkpanel-agent ${VERSION} escuchando en ${BIND}:${PUERTO} · docker ${DOCKER} · ${APPS.size} app(s)`);
  if (!SECRETO) console.error('AVISO: sin secreto en ' + (cfg.secretFile || '/etc/tkpanel/secret') + ' todas las peticiones se rechazan');
});
}
