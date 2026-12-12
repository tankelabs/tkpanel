// Prueba del listado de contenedores y de acciones sobre contenedores sueltos.
const fs = require('node:fs');
const crypto = require('node:crypto');
const BASE = (process.argv[3] || 'http://127.0.0.1:8795').replace(/\/+$/, '') + '/api/v1/';
const SECRETO = fs.readFileSync(process.argv[2] || './secret', 'utf8').trim();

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
const comprobar = (n, ok, d = '') => { if (ok) { pasan += 1; console.log('PASA  ', n.padEnd(30), d); } else { fallan += 1; console.log('FALLA ', n.padEnd(30), d); } };

(async () => {
  const l = await verbo('contenedores');
  const lista = l.json.contenedores || [];
  comprobar('listar contenedores', l.codigo === 200 && lista.length >= 3, `${lista.length}: ${lista.map((c) => c.nombre).join(',')}`);
  const app = lista.find((c) => c.nombre === 'demo-app');
  comprobar('marca declarada', !!app && app.declarada === true, JSON.stringify(app && { d: app.declarada, p: app.protegido }));
  comprobar('trae puertos', !!app && Array.isArray(app.puertos) && app.puertos[0] === 8081, JSON.stringify(app && app.puertos));

  const otra = await verbo('ps', { app: 'demo-otra' });
  comprobar('ps de contenedor suelto', otra.codigo === 200 && otra.json.running === true, otra.codigo + ' ' + (otra.json.error || ''));

  const prot = await verbo('restart', { app: 'hermes-agent' });
  comprobar('protegido sigue vetado', prot.codigo === 409, prot.codigo + ' ' + (prot.json.error || ''));

  const raro = await verbo('restart', { app: 'con espacios' });
  comprobar('nombre inválido → 400', raro.codigo === 400, raro.codigo + ' ' + (raro.json.error || ''));

  const re = await verbo('restart', { app: 'demo-otra' });
  comprobar('reiniciar suelto', re.codigo === 200, re.codigo + ' ' + (re.json.error || ''));

  // --- clasificación ---
  const cl = (n) => (lista.find((x) => x.nombre === n) || {}).clasificacion || {};
  const otra2 = cl('demo-otra');
  comprobar('datos fuera con volumen', otra2.datos === 'fuera', otra2.datos + ' · ' + otra2.motivoDatos);
  comprobar('laboratorio reconocido', cl('demo-app').laboratorio === true, JSON.stringify({ seg: cl('demo-app').seguro, lab: cl('demo-app').laboratorio }));
  const pub = cl('demo-publico');
  comprobar('detecta 0.0.0.0', pub.avisos.some((a) => a.includes('0.0.0.0')), pub.avisos.join(' | ').slice(0, 70));
  comprobar('detecta privilegiado', pub.privilegiado === true && pub.seguro === false, 'privilegiado=' + pub.privilegiado);
  comprobar('avisa sin límites', pub.avisos.some((a) => a.includes('memoria')), pub.avisos.length + ' avisos');
  comprobar('política cumplida en lab', cl('demo-app').politica.cumple === true, JSON.stringify(cl('demo-app').politica.faltan));
  comprobar('política incumplida', pub.politica.cumple === false, pub.politica.faltan.join(' | ').slice(0, 60));

  console.log(`\n${pasan}/${pasan + fallan} pasan`);
  process.exit(fallan ? 1 : 0);
})();
