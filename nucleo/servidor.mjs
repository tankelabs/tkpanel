// TKPanel · servidor propio.
//
// Sirve la interfaz, guarda el acceso (TOTP + códigos de recuperación) y habla
// con el agente del host firmando cada petición. Un solo proceso, sin
// dependencias obligatorias: si `otpauth` está instalado se usa para los
// códigos; si no, el alta queda en modo manual (secreto en texto).
//
//   node nucleo/servidor.mjs --config config.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const cfgRuta = args.includes('--config') ? args[args.indexOf('--config') + 1] : './config.json';
const cfg = JSON.parse(fs.readFileSync(cfgRuta, 'utf8'));

const PUERTO = Number(cfg.puerto || 8796);
const BIND = cfg.bind || '127.0.0.1';
const RAIZ = path.resolve(cfg.raiz || './panel');
const DB_RUTA = cfg.db || './tkpanel.db';
const AGENTE = cfg.agente || 'http://127.0.0.1:8795';
const SECRETO_AGENTE = () => fs.readFileSync(cfg.secretoAgente || './secret', 'utf8').trim();
const EMISOR = cfg.emisor || 'TKPanel';
const CUENTA = cfg.cuenta || 'panel';

// TOTP: obligatorio si está, si no el alta enseña el secreto para copiarlo.
let OTP = null;
try { OTP = await import('otpauth'); } catch { OTP = null; }

const db = new DatabaseSync(DB_RUTA);
db.exec(`
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS usuario (id INTEGER PRIMARY KEY CHECK (id = 1), creado TEXT NOT NULL,
    secreto TEXT NOT NULL, confirmado INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS codigos (hash TEXT PRIMARY KEY, usado TEXT);
  CREATE TABLE IF NOT EXISTS sesiones (token TEXT PRIMARY KEY, creada TEXT NOT NULL, hasta TEXT NOT NULL,
    ip TEXT, recordar INTEGER NOT NULL DEFAULT 0, csrf TEXT NOT NULL, reauth TEXT);
  CREATE TABLE IF NOT EXISTS accesos (ts TEXT NOT NULL, ip TEXT, resultado TEXT NOT NULL, detalle TEXT);
  CREATE TABLE IF NOT EXISTS intentos (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, desde TEXT NOT NULL);
`);
try { fs.chmodSync(DB_RUTA, 0o600); } catch {}

// ---------- utilidades ----------
const ahora = () => new Date().toISOString();
const azar = (n = 32) => crypto.randomBytes(n).toString('hex');
const huella = (t) => crypto.createHash('sha256').update(t).digest('hex');

function auditar(req, resultado, detalle = '') {
  db.prepare('INSERT INTO accesos (ts, ip, resultado, detalle) VALUES (?,?,?,?)')
    .run(ahora(), ipDe(req), resultado, detalle);
}

function ipDe(req) {
  const f = req.headers['x-forwarded-for'];
  return (f ? String(f).split(',')[0].trim() : req.socket.remoteAddress || '').replace('::ffff:', '');
}

function usuario() {
  return db.prepare('SELECT * FROM usuario WHERE id = 1').get();
}

function sesionDe(req) {
  const par = (req.headers.cookie || '').split(';').map((x) => x.trim())
    .find((x) => x.startsWith(COOKIE + '='));
  if (!par) return null;
  const token = par.slice(COOKIE.length + 1);
  const s = db.prepare('SELECT * FROM sesiones WHERE token = ?').get(token);
  if (!s) return null;
  if (new Date(s.hasta) <= new Date()) { db.prepare('DELETE FROM sesiones WHERE token = ?').run(token); return null; }
  return { ...s, token };
}

function marcarIntento(req, bien) {
  const ip = ipDe(req);
  if (bien) { db.prepare('DELETE FROM intentos WHERE ip = ?').run(ip); return; }
  const fila = db.prepare('SELECT * FROM intentos WHERE ip = ?').get(ip);
  if (!fila) db.prepare('INSERT INTO intentos (ip, n, desde) VALUES (?,1,?)').run(ip, ahora());
  else db.prepare('UPDATE intentos SET n = n + 1 WHERE ip = ?').run(ip);
}

// Cinco fallos en 15 minutos y la puerta se cierra sola un rato.
function bloqueado(req) {
  const f = db.prepare('SELECT * FROM intentos WHERE ip = ?').get(ipDe(req));
  if (!f) return 0;
  const minutos = (Date.now() - new Date(f.desde).getTime()) / 60000;
  if (minutos > 15) { db.prepare('DELETE FROM intentos WHERE ip = ?').run(ipDe(req)); return 0; }
  return f.n >= 5 ? Math.ceil(15 - minutos) : 0;
}

function codigoValido(secreto, codigo) {
  if (!/^\d{6}$/.test(String(codigo || ''))) return false;
  if (OTP) {
    const t = new OTP.TOTP({ secret: secreto, digits: 6, period: 30, algorithm: 'SHA1' });
    return t.validate({ token: String(codigo), window: 1 }) !== null;
  }
  return false;
}

function uriOtpauth(secreto) {
  return `otpauth://totp/${encodeURIComponent(EMISOR)}:${encodeURIComponent(CUENTA)}`
    + `?secret=${secreto}&issuer=${encodeURIComponent(EMISOR)}&algorithm=SHA1&digits=6&period=30`;
}

async function qrSvg(texto) {
  // El QR es opcional: si el paquete no está, el alta enseña el secreto en texto.
  try {
    const qr = await import('qrcode');
    return await qr.toString(texto, { type: 'svg', margin: 1, width: 220 });
  } catch { return null; }
}

function codigosRecuperacion() {
  const lista = [];
  for (let i = 0; i < 10; i += 1) {
    const crudo = crypto.randomBytes(5).toString('hex').toUpperCase().match(/.{5}/g).join('-');
    lista.push(crudo);
    db.prepare('INSERT INTO codigos (hash, usado) VALUES (?, NULL)').run(huella(crudo));
  }
  return lista;
}

const COOKIE = '__Host-tkpanel';
const CRITICOS = new Set(['down', 'restart', 'recrear', 'foto']);

function responder(res, codigo, cuerpo, cabeceras = {}) {
  const texto = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
  res.writeHead(codigo, {
    'content-type': typeof cuerpo === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...cabeceras
  });
  res.end(texto);
}

function cuerpo(res, data, extra = {}) { responder(res, 200, data, extra); }

function nuevaSesion(req, res, recordar) {
  const token = azar(32);
  const csrf = azar(24);
  const dias = recordar ? 30 : 0.5;
  const hasta = new Date(Date.now() + dias * 86400000).toISOString();
  db.prepare('INSERT INTO sesiones (token, creada, hasta, ip, recordar, csrf, reauth) VALUES (?,?,?,?,?,?,NULL)')
    .run(token, ahora(), hasta, ipDe(req), recordar ? 1 : 0, csrf);
  res.setHeader('set-cookie', `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.round(dias * 86400)}`);
  return { csrf, hasta };
}

function leerCuerpo(req, max = 8192) {
  return new Promise((ok, mal) => {
    let n = 0; const trozos = [];
    req.on('data', (t) => {
      n += t.length;
      if (n > max) { mal(new Error('cuerpo grande')); req.destroy(); return; }
      trozos.push(t);
    });
    req.on('end', () => {
      const crudo = Buffer.concat(trozos).toString('utf8');
      if (!crudo) return ok({});
      try { ok(JSON.parse(crudo)); } catch { mal(new Error('json inválido')); }
    });
    req.on('error', mal);
  });
}

async function firmarAgente(verbo, datos) {
  const crudo = JSON.stringify(datos);
  const ts = Date.now();
  const nonce = crypto.randomBytes(16).toString('hex');
  const firma = crypto.createHmac('sha256', SECRETO_AGENTE())
    .update(ts + '.' + nonce + '.' + crudo).digest('hex');
  const r = await fetch(AGENTE + '/api/v1/' + verbo, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-tk-timestamp': String(ts), 'x-tk-nonce': nonce, 'x-tk-signature': firma
    },
    body: crudo,
    signal: AbortSignal.timeout(60000)
  });
  return { codigo: r.status, json: await r.json().catch(() => ({})) };
}

// ---------- estáticos ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
  + "connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

function estatico(req, res, ruta) {
  const rel = ruta === '/' ? 'index.html' : ruta.replace(/^\/+/, '');
  if (rel.includes('..')) return responder(res, 400, 'ruta inválida');
  const abs = path.join(RAIZ, rel);
  if (!abs.startsWith(RAIZ) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return responder(res, 404, 'no está');
  }
  const tipo = TIPOS[path.extname(abs)] || 'application/octet-stream';
  const buf = fs.readFileSync(abs);
  res.writeHead(200, {
    'content-type': tipo, 'content-length': buf.length, 'cache-control': 'no-store',
    'content-security-policy': CSP, 'x-frame-options': 'DENY',
    'strict-transport-security': 'max-age=31536000; includeSubDomains'
  });
  res.end(buf);
}

// ---------- servidor ----------
const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ruta = url.pathname;

  // Las piezas del acceso son públicas: sin ellas no se puede ni pedir el código.
  const PUBLICOS = new Set(['/acceso.html', '/alta.html', '/acceso.js', '/estilos-acceso.css']);
  if (req.method === 'GET' && PUBLICOS.has(ruta)) return estatico(req, res, ruta);
  if (req.method === 'GET' && ruta === '/acceso') return estatico(req, res, '/acceso.html');
  if (req.method === 'GET' && ruta === '/alta') return estatico(req, res, '/alta.html');

  if (req.method === 'GET' && ruta === '/api/acceso/estado') {
    const s = sesionDe(req);
    const u = usuario();
    return cuerpo(res, {
      autenticado: !!s, hayUsuario: !!u, confirmado: !!(u && u.confirmado),
      csrf: s ? s.csrf : null, reauth: !!(s && s.reauth && new Date(s.reauth) > new Date()),
      otp: !!OTP, hasta: s ? s.hasta : null
    });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/alta') {
    if (usuario()) return responder(res, 409, { error: 'el acceso ya está configurado' });
    let datos;
    try { datos = await leerCuerpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
    const secreto = OTP ? new OTP.Secret({ size: 20 }).base32 : azar(10).toUpperCase();
    db.prepare('INSERT INTO usuario (id, creado, secreto, confirmado) VALUES (1,?,?,0)').run(ahora(), secreto);
    const codes = codigosRecuperacion();
    auditar(req, 'alta', 'secreto generado');
    return cuerpo(res, {
      secreto, uri: uriOtpauth(secreto), qr: await qrSvg(uriOtpauth(secreto)), codigos: codes, otp: !!OTP
    });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/confirmar') {
    const u = usuario();
    if (!u) return responder(res, 409, { error: 'no hay alta en curso' });
    let datos;
    try { datos = await leerCuerpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
    if (!codigoValido(u.secreto, datos.codigo)) {
      marcarIntento(req, false); auditar(req, 'alta-fallo', 'código inválido');
      return responder(res, 400, { error: 'código inválido' });
    }
    db.prepare('UPDATE usuario SET confirmado = 1 WHERE id = 1').run();
    marcarIntento(req, true);
    const s = nuevaSesion(req, res, true);
    auditar(req, 'alta-ok', 'acceso confirmado');
    return cuerpo(res, { ok: true, csrf: s.csrf });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/entrar') {
    const espera = bloqueado(req);
    if (espera) {
      auditar(req, 'bloqueo', 'demasiados intentos');
      return responder(res, 429, { error: `demasiados intentos. Prueba en ${espera} minutos` });
    }
    let datos;
    try { datos = await leerCuerpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
    const u = usuario();
    if (!u || !u.confirmado) return responder(res, 409, { error: 'el acceso no está configurado' });

    const texto = String(datos.codigo || '').trim();
    let bien = codigoValido(u.secreto, texto);
    let como = 'código';
    if (!bien && /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(texto.toUpperCase())) {
      const h = huella(texto.toUpperCase());
      const fila = db.prepare('SELECT * FROM codigos WHERE hash = ? AND usado IS NULL').get(h);
      if (fila) { db.prepare('UPDATE codigos SET usado = ? WHERE hash = ?').run(ahora(), h); bien = true; como = 'recuperación'; }
    }
    if (!bien) { marcarIntento(req, false); auditar(req, 'entrada-fallo', 'código inválido'); return responder(res, 401, { error: 'código inválido' }); }

    marcarIntento(req, true);
    const s = nuevaSesion(req, res, !!datos.recordar);
    auditar(req, 'entrada-ok', como + (datos.recordar ? ' · recordar' : ''));
    return cuerpo(res, { ok: true, csrf: s.csrf, como });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/salir') {
    const s = sesionDe(req);
    if (s) db.prepare('DELETE FROM sesiones WHERE token = ?').run(s.token);
    res.setHeader('set-cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    return cuerpo(res, { ok: true });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/salir-todas') {
    const s = sesionDe(req);
    if (!s) return responder(res, 401, { error: 'sin sesión' });
    db.prepare('DELETE FROM sesiones').run();
    auditar(req, 'sesiones-cerradas', 'todas');
    return cuerpo(res, { ok: true, cerradas: true });
  }

  if (req.method === 'POST' && ruta === '/api/acceso/reauth') {
    const s = sesionDe(req);
    if (!s) return responder(res, 401, { error: 'sin sesión' });
    const espera = bloqueado(req);
    if (espera) return responder(res, 429, { error: `demasiados intentos. Prueba en ${espera} minutos` });
    let datos;
    try { datos = await leerCuerpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
    const u = usuario();
    if (!codigoValido(u.secreto, datos.codigo)) {
      marcarIntento(req, false); auditar(req, 'reauth-fallo', 'código inválido');
      return responder(res, 401, { error: 'código inválido' });
    }
    marcarIntento(req, true);
    const hasta = new Date(Date.now() + 5 * 60000).toISOString();
    db.prepare('UPDATE sesiones SET reauth = ? WHERE token = ?').run(hasta, s.token);
    auditar(req, 'reauth-ok', '5 minutos');
    return cuerpo(res, { ok: true, hasta });
  }

  if (req.method === 'GET' && ruta === '/api/acceso/accesos') {
    const s = sesionDe(req);
    if (!s) return responder(res, 401, { error: 'sin sesión' });
    const filas = db.prepare('SELECT ts, ip, resultado, detalle FROM accesos ORDER BY ts DESC LIMIT 50').all();
    return cuerpo(res, { accesos: filas });
  }

  if (req.method === 'POST' && ruta.startsWith('/api/tkpanel/')) {
    const s = sesionDe(req);
    if (!s) return responder(res, 401, { error: 'sin sesión' });
    if (req.headers['x-tk-csrf'] !== s.csrf) {
      auditar(req, 'csrf-fallo', ruta);
      return responder(res, 403, { error: 'token CSRF inválido' });
    }
    const verbo = ruta.split('/').pop();
    if (!/^[a-z]{2,20}$/.test(verbo)) return responder(res, 400, { error: 'verbo inválido' });
    if (CRITICOS.has(verbo) && !(s.reauth && new Date(s.reauth) > new Date())) {
      return responder(res, 428, { error: 'hace falta confirmar el código de nuevo', reauth: true });
    }
    let datos = {};
    try { datos = await leerCuerpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
    try {
      const r = await firmarAgente(verbo, datos);
      auditar(req, verbo + (r.codigo < 400 ? '-ok' : '-fallo'), String(datos.app || '') + ' ' + r.codigo);
      return cuerpo(res, r.json, { });
    } catch (e) {
      auditar(req, verbo + '-error', e.message);
      return responder(res, 502, { error: 'el agente no responde' });
    }
  }

  if (ruta.startsWith('/api/')) return responder(res, 404, { error: 'no existe' });

  const s = sesionDe(req);
  if (!s) {
    res.writeHead(302, { location: usuario() && usuario().confirmado ? '/acceso' : '/alta' });
    return res.end();
  }
  return estatico(req, res, ruta);
});

servidor.listen(PUERTO, BIND, () => {
  const u = usuario();
  console.log(`tkpanel ${cfg.version || ''} en http://${BIND}:${PUERTO} · acceso ${u ? 'configurado' : 'pendiente'} · otp ${OTP ? 'sí' : 'no'}`);
});

export { db, servidor };
