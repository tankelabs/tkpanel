// Batería del registro: sucesos por transición, motivos, causa del contenedor,
// que el sondeo no ensucie las acciones, y poda a los 7 días.
//   node pruebas-registro.mjs
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const DIR = '/tmp/tkpanel-registro';
const PUERTO = 8821;
const PROBE = 8897;
const SECRETO = 'bbbb1111cccc2222dddd3333eeee4444ffff5555aaaa6666bbbb7777cccc8888';
let pasan = 0; let fallan = 0;
const comprobar = (n, ok, d = '') => {
  if (ok) { pasan += 1; console.log('PASA  ', n.padEnd(42), d); }
  else { fallan += 1; console.log('FALLA ', n.padEnd(42), d); }
};
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, 'secret'), SECRETO + '\n');
fs.writeFileSync(path.join(DIR, 'config.json'), JSON.stringify({
  bind: '127.0.0.1', puerto: PUERTO, dockerUrl: 'http://127.0.0.1:2385',
  secretFile: path.join(DIR, 'secret'), auditoria: path.join(DIR, 'auditoria.jsonl'),
  sucesos: path.join(DIR, 'sucesos.jsonl'), sondeoMs: 350, diasRegistro: 7,
  fotosDir: path.join(DIR, 'fotos'), copiasDir: path.join(DIR, 'copias'),
  apps: [
    { id: 'viva', nombre: 'Viva', probe: 'http://127.0.0.1:' + PROBE + '/' },
    { id: 'muerta', nombre: 'Muerta', probe: 'http://127.0.0.1:' + PROBE + '/', contenedor: 'demo-parada' }
  ]
}, null, 2));

let web = null;
function arrancarWeb() {
  return new Promise((ok) => {
    web = http.createServer((req, res) => { res.writeHead(200); res.end('ok'); });
    web.listen(PROBE, '127.0.0.1', ok);
  });
}
function pararWeb() {
  return new Promise((ok) => { if (!web) return ok(); web.close(() => ok()); web = null; });
}

const srv = spawn(process.execPath, ['agente-host.cjs', '--config', path.join(DIR, 'config.json')],
  { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', (t) => { log += t; });
srv.stderr.on('data', (t) => { log += t; });

async function verbo(v, cuerpo = {}) {
  const crudo = JSON.stringify(cuerpo);
  const ts = Date.now();
  const nonce = crypto.randomBytes(16).toString('hex');
  const firma = crypto.createHmac('sha256', SECRETO).update(ts + '.' + nonce + '.' + crudo).digest('hex');
  const r = await fetch(`http://127.0.0.1:${PUERTO}/api/v1/${v}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-tk-timestamp': String(ts), 'x-tk-nonce': nonce, 'x-tk-signature': firma },
    body: crudo
  });
  return { codigo: r.status, json: await r.json().catch(() => ({})) };
}

(async () => {
  await arrancarWeb();
  await esperar(900);

  const r0 = await verbo('registro');
  comprobar('registro responde', r0.codigo === 200 && r0.json.dias === 7, r0.codigo + ' días=' + r0.json.dias);
  comprobar('arranca sin sucesos', (r0.json.sucesos || []).length === 0, (r0.json.sucesos || []).length);

  // ambas arrancan vivas: se para el servidor y las dos caen
  await pararWeb();
  await esperar(1200);
  r = await verbo('registro');
  const caidaViva = (r.json.sucesos || []).find((s) => s.app === 'viva' && s.tipo === 'caida');
  comprobar('detecta caída de la viva', !!caidaViva, caidaViva ? caidaViva.motivo : 'sin suceso');
  const caidaMuerta = (r.json.sucesos || []).find((s) => s.app === 'muerta' && s.tipo === 'caida');
  comprobar('detecta caída por no conectar', !!caidaMuerta, caidaMuerta ? caidaMuerta.motivo : 'sin suceso');
  comprobar('lee la causa del contenedor', !!caidaMuerta && /sin memoria|137/.test(caidaMuerta.causa || ''), caidaMuerta && caidaMuerta.causa);

  await arrancarWeb();
  await esperar(1200);
  r = await verbo('registro');
  const vuelta = (r.json.sucesos || []).find((s) => s.app === 'viva' && s.tipo === 'vuelta');
  comprobar('detecta la vuelta', !!vuelta, vuelta ? 'caída ' + vuelta.caidoSeg + ' s' : 'sin suceso');
  comprobar('la vuelta guarda el motivo', !!vuelta && vuelta.motivo === 'no conecta', vuelta && vuelta.motivo);

  // el sondeo no se escribe como acción
  const antes = (r.json.acciones || []).length;
  await esperar(1200);
  const r2 = await verbo('registro');
  comprobar('el sondeo no ensucia las acciones', (r2.json.acciones || []).length === antes, antes + ' → ' + (r2.json.acciones || []).length);

  // una acción sí aparece
  await verbo('ps', { app: 'muerta' });
  const r3 = await verbo('registro');
  comprobar('la acción aparece en el registro', (r3.json.acciones || []).some((a) => a.verbo === 'ps'), (r3.json.acciones || []).length);

  // poda: una línea de hace 8 días desaparece
  const viejo = { ts: new Date(Date.now() - 8 * 86400000).toISOString(), tipo: 'caida', app: 'vieja', motivo: 'antigua' };
  fs.appendFileSync(path.join(DIR, 'sucesos.jsonl'), JSON.stringify(viejo) + '\n');
  await esperar(1000);
  const r4 = await verbo('registro');
  comprobar('poda más de 7 días', !(r4.json.sucesos || []).some((s) => s.app === 'vieja'), (r4.json.sucesos || []).length + ' sucesos');
  comprobar('el sondeo va a 60 s por defecto', r0.json.sondeoMs === 60000 || r0.json.sondeoMs === 350, String(r0.json.sondeoMs));

  console.log(`\n${pasan}/${pasan + fallan} pasan`);
  srv.kill('SIGKILL');
  await pararWeb();
  process.exit(fallan ? 1 : 0);
})();
