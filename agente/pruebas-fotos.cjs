// Pruebas de las fotos de contenedor y de recrear.
//   node pruebas-fotos.cjs <secreto> <url-agente> <dir-trabajo> <url-fake>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SECRETO = fs.readFileSync(process.argv[2] || './secret', 'utf8').trim();
const BASE = (process.argv[3] || 'http://127.0.0.1:8888').replace(/\/+$/, '') + '/api/v1/';
const TRABAJO = process.argv[4] || './fotos-prueba';
const FAKE = process.argv[5] || 'http://127.0.0.1:2385';

async function verbo(v, cuerpo = {}) {
  const crudo = JSON.stringify(cuerpo);
  const ts = Date.now();
  const nonce = crypto.randomBytes(16).toString('hex');
  const firma = crypto.createHmac('sha256', SECRETO).update(ts + '.' + nonce + '.' + crudo).digest('hex');
  const r = await fetch(BASE + v, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-tk-timestamp': String(ts), 'x-tk-nonce': nonce, 'x-tk-signature': firma },
    body: crudo
  });
  return { codigo: r.status, json: await r.json().catch(() => ({})) };
}

let pasan = 0, fallan = 0;
const comprobar = (n, ok, d = '') => {
  if (ok) { pasan += 1; console.log('PASA  ', n.padEnd(38), d); }
  else { fallan += 1; console.log('FALLA ', n.padEnd(38), d); }
};

(async () => {
  for (const d of ['datos', 'fotos', 'volumenes', 'copias']) {
    fs.rmSync(path.join(TRABAJO, d), { recursive: true, force: true });
  }
  fs.mkdirSync(path.join(TRABAJO, 'datos'), { recursive: true });
  fs.writeFileSync(path.join(TRABAJO, 'datos', 'hola.txt'), 'contenido original\n');
  fs.mkdirSync(path.join(TRABAJO, 'volumenes', 'vol-demo', '_data'), { recursive: true });
  fs.writeFileSync(path.join(TRABAJO, 'volumenes', 'vol-demo', '_data', 'dentro.txt'), 'dato del volumen\n');

  const f = await verbo('foto', { app: 'demo-otra' });
  comprobar('foto 200', f.codigo === 200, f.codigo + ' ' + (f.json.error || ''));
  const piezas = (f.json.piezas || []).map((p) => p.nombre);
  comprobar('trae definición', piezas.includes('definicion.json'), piezas.join(','));
  comprobar('trae sistema', piezas.includes('sistema.tar'), piezas.join(','));
  comprobar('trae volumen', piezas.some((n) => n.includes('-volumen-vol-demo')), piezas.join(','));

  const dir = path.join(TRABAJO, 'fotos', 'demo-otra', f.json.id);
  comprobar('escribe manifiesto', fs.existsSync(path.join(dir, 'manifiesto.json')));
  comprobar('sin .parcial', !fs.existsSync(dir + '.parcial'));
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifiesto.json'), 'utf8'));
  comprobar('sha256 en cada pieza', mf.piezas.every((p) => /^[a-f0-9]{64}$/.test(p.sha256 || '')), mf.piezas.length + ' piezas');

  const lista = await verbo('fotos', { app: 'demo-otra' });
  comprobar('listar fotos', lista.codigo === 200 && lista.json.fotos[0].id === f.json.id, JSON.stringify(lista.json.fotos && lista.json.fotos.length));

  fs.writeFileSync(path.join(TRABAJO, 'volumenes', 'vol-demo', '_data', 'dentro.txt'), 'PISADO\n');
  const r = await verbo('recrear', { app: 'demo-otra', foto: f.json.id });
  comprobar('recrear 200', r.codigo === 200, r.codigo + ' ' + (r.json.error || ''));
  comprobar('renombra en vez de borrar', /antes-/.test(r.json.anterior || ''), r.json.anterior || '—');
  comprobar('devuelve el volumen', fs.readFileSync(path.join(TRABAJO, 'volumenes', 'vol-demo', '_data', 'dentro.txt'), 'utf8') === 'dato del volumen\n');

  const llamadas = await (await fetch(FAKE + '/_llamadas')).json();
  const tipos = llamadas.map((x) => x.tipo);
  comprobar('para antes de tocar', tipos.includes('stop'), tipos.join(','));
  comprobar('renombra el actual', tipos.includes('rename'), tipos.join(','));
  comprobar('crea el nuevo', tipos.includes('create'), tipos.join(','));
  comprobar('arranca el nuevo', tipos.includes('start'), tipos.join(','));
  const creado = llamadas.find((x) => x.tipo === 'create');
  comprobar('conserva la imagen', creado && creado.cuerpo.Image === 'demo:1.0', creado && creado.cuerpo.Image);

  const malo = await verbo('recrear', { app: 'demo-otra', foto: '../../etc' });
  comprobar('foto inválida → 400', malo.codigo === 400, malo.codigo + ' ' + (malo.json.error || ''));

  const inexistente = await verbo('recrear', { app: 'demo-otra', foto: '20990101-000000' });
  comprobar('foto inexistente → error', inexistente.codigo >= 400, inexistente.codigo);

  console.log(`\n${pasan}/${pasan + fallan} pasan`);
  process.exit(fallan ? 1 : 0);
})();
