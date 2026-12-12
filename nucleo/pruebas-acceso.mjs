// Batería del acceso propio: alta, confirmación, entrada, límites, CSRF y re-auth.
//   node nucleo/pruebas-acceso.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';

const AQUI = import.meta.dirname;                 // …/nucleo
const PANEL = path.resolve(AQUI, '..', 'panel');   // …/panel
const DIR = '/tmp/tkpanel-acceso';
const PUERTO = 8811;
const BASE = `http://127.0.0.1:${PUERTO}`;

let pasan = 0; let fallan = 0;
const comprobar = (n, ok, d = '') => {
  if (ok) { pasan += 1; console.log('PASA  ', n.padEnd(40), d); }
  else { fallan += 1; console.log('FALLA ', n.padEnd(40), d); }
};

fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, 'secret'), 'a'.repeat(64) + '\n');
fs.writeFileSync(path.join(DIR, 'config.json'), JSON.stringify({
  puerto: PUERTO, bind: '127.0.0.1', raiz: PANEL,
  db: path.join(DIR, 'tk.db'), agente: 'http://127.0.0.1:9', secretoAgente: path.join(DIR, 'secret'),
  emisor: 'TKPanel', cuenta: 'prueba'
}, null, 2));

const srv = spawn(process.execPath, [path.join(AQUI, 'servidor.mjs'), '--config', path.join(DIR, 'config.json')],
  { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', (t) => { log += t; });
srv.stderr.on('data', (t) => { log += t; });

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
let cookie = '';

async function api(ruta, cuerpo, extra = {}) {
  const r = await fetch(BASE + ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...extra },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { codigo: r.status, json: await r.json().catch(() => ({})) };
}

const codigoDe = (secreto) => new OTPAuth.TOTP({ secret: secreto, digits: 6, period: 30 }).generate();
const codigoInvalido = (secreto) => {
  const real = codigoDe(secreto);
  return String((Number(real) + 1) % 1000000).padStart(6, '0');
};

try {
  await esperar(700);
  comprobar('el servidor arranca', log.includes('tkpanel'), log.split('\n')[0]);

  const est = await api('/api/acceso/estado');
  comprobar('sin usuario al principio', est.json.hayUsuario === false, JSON.stringify(est.json.hayUsuario));

  const alta = await api('/api/acceso/alta', {});
  comprobar('alta genera secreto', alta.codigo === 200 && /^[A-Z2-7]{16,}$/.test(alta.json.secreto), (alta.json.secreto || '').slice(0, 6) + '…');
  comprobar('alta da diez códigos', (alta.json.codigos || []).length === 10);
  comprobar('alta da uri otpauth', String(alta.json.uri).startsWith('otpauth://totp/'), String(alta.json.uri).slice(0, 24));

  const otra = await api('/api/acceso/alta', {});
  comprobar('no se puede repetir el alta', otra.codigo === 409, otra.codigo);

  const malo = await api('/api/acceso/confirmar', { codigo: codigoInvalido(alta.json.secreto) });
  comprobar('confirma con código malo → 400', malo.codigo === 400, malo.codigo);

  const conf = await api('/api/acceso/confirmar', { codigo: codigoDe(alta.json.secreto) });
  comprobar('confirma con código bueno', conf.codigo === 200 && !!conf.json.csrf, conf.codigo);
  comprobar('deja cookie de sesión', cookie.startsWith('__Host-tkpanel='), cookie.slice(0, 22) + '…');

  // reinicio limpio de sesión para probar la entrada normal
  cookie = '';
  const malEntrar = await api('/api/acceso/entrar', { codigo: '000000' });
  comprobar('entrar con código malo → 401', malEntrar.codigo === 401 || malEntrar.codigo === 429, malEntrar.codigo);

  const entrar = await api('/api/acceso/entrar', { codigo: codigoDe(alta.json.secreto), recordar: true });
  comprobar('entrar con código bueno', entrar.codigo === 200, entrar.codigo);
  const csrf = entrar.json.csrf;

  const sinCsrf = await api('/api/tkpanel/contenedores', {});
  comprobar('acción sin CSRF → 403', sinCsrf.codigo === 403, sinCsrf.codigo);

  const conCsrf = await api('/api/tkpanel/contenedores', {}, { 'x-tk-csrf': csrf });
  comprobar('acción con CSRF llega al agente', conCsrf.codigo === 502, conCsrf.codigo + ' ' + (conCsrf.json.error || ''));

  const critico = await api('/api/tkpanel/down', { app: 'demo-app' }, { 'x-tk-csrf': csrf });
  comprobar('acción crítica pide re-auth → 428', critico.codigo === 428, critico.codigo);

  const re = await api('/api/acceso/reauth', { codigo: codigoDe(alta.json.secreto) });
  comprobar('re-auth con código bueno', re.codigo === 200, re.codigo);

  const critico2 = await api('/api/tkpanel/down', { app: 'demo-app' }, { 'x-tk-csrf': csrf });
  comprobar('tras re-auth ya pasa (502 del agente)', critico2.codigo === 502, critico2.codigo);

  // código de recuperación: sirve una vez
  cookie = '';
  const rec = await api('/api/acceso/entrar', { codigo: alta.json.codigos[0] });
  comprobar('código de recuperación entra', rec.codigo === 200 && rec.json.como === 'recuperación', rec.json.como);
  cookie = '';
  const rec2 = await api('/api/acceso/entrar', { codigo: alta.json.codigos[0] });
  comprobar('el mismo código no sirve dos veces', rec2.codigo !== 200, rec2.codigo);

  // límite de intentos: cinco fallos y bloqueo
  cookie = '';
  for (let i = 0; i < 5; i += 1) await api('/api/acceso/entrar', { codigo: '111111' });
  const bloq = await api('/api/acceso/entrar', { codigo: codigoDe(alta.json.secreto) });
  comprobar('bloqueo por intentos → 429', bloq.codigo === 429, bloq.codigo + ' ' + (bloq.json.error || ''));

  const est2 = await api('/api/acceso/estado');
  comprobar('estado dice no autenticado', est2.json.autenticado === false);

  const ace = await fetch(BASE + '/api/acceso/accesos', { headers: { cookie } });
  comprobar('registro de accesos pide sesión', ace.status === 401, ace.status);

  console.log(`\n${pasan}/${pasan + fallan} pasan`);
} finally {
  srv.kill('SIGKILL');
  process.exit(fallan ? 1 : 0);
}
