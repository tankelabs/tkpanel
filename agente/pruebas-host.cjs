// Pruebas del agente real contra el Docker falso: seguridad + funcionamiento.
// Uso: node pruebas-host.cjs <base> <secreto>
const crypto = require('node:crypto');
const fs = require('node:fs');

const BASE = process.argv[2] || 'http://127.0.0.1:8795';
const SECRETO = fs.readFileSync(process.argv[3] || './secret', 'utf8').trim();

const firmar = (cuerpo, o = {}) => {
  const ts = o.ts || Date.now();
  const nonce = o.nonce || crypto.randomBytes(16).toString('hex');
  const firma = crypto.createHmac('sha256', o.secreto || SECRETO).update(`${ts}.${nonce}.${cuerpo}`).digest('hex');
  return { 'x-tk-timestamp': String(ts), 'x-tk-nonce': nonce, 'x-tk-signature': firma };
};

async function pedir(verbo, cuerpo, o = {}) {
  const crudo = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
  const cab = { 'content-type': 'application/json', ...firmar(crudo, o) };
  if (o.sinFirma) delete cab['x-tk-signature'];
  const r = await fetch(`${BASE}/api/v1/${verbo}`, { method: 'POST', headers: cab, body: crudo });
  const texto = await r.text();
  let json; try { json = JSON.parse(texto); } catch { json = { crudo: texto.slice(0, 80) }; }
  return { codigo: r.status, json };
}

const casos = [];
const probar = async (nombre, esperado, fn) => {
  try {
    const { codigo, json } = await fn();
    casos.push({ nombre, esperado, codigo, ok: codigo === esperado, detalle: json.error || json.detalle || (json.action ? json.action + ' ' + (json.ms ?? '') + ' ms' : (json.estado || json.lines?.length + ' líneas' || '')) });
  } catch (e) { casos.push({ nombre, esperado, codigo: 'ERR', ok: false, detalle: e.message }); }
};

(async () => {
  // funcionamiento
  await probar('ps demo-app', 200, () => pedir('ps', { app: 'demo-app' }));
  await probar('ps pedidos (detenido)', 200, () => pedir('ps', { app: 'demo-parada' }));
  await probar('logs 3 líneas', 200, () => pedir('logs', { app: 'demo-app', lines: 3 }));
  await probar('restart demo-app', 200, () => pedir('restart', { app: 'demo-app' }));
  await probar('down parranda', 200, () => pedir('down', { app: 'demo-otra' }));
  await probar('up parranda', 200, () => pedir('up', { app: 'demo-otra' }));
  await probar('deploy no implementado', 501, () => pedir('deploy', { app: 'demo-app', version: '1.0.0' }));

  // prevuelo: montaje roto no debe tumbar el contenedor
  await probar('montaje roto → 409', 409, () => pedir('restart', { app: 'demo-rota' }));

  // protección
  await probar('hermes-agent protegido', 409, () => pedir('restart', { app: 'protegida' }));

  // seguridad
  await probar('sin firma', 401, () => pedir('restart', { app: 'demo-app' }, { sinFirma: true }));
  await probar('secreto ajeno', 401, () => pedir('restart', { app: 'demo-app' }, { secreto: 'otro' }));
  await probar('timestamp viejo', 401, () => pedir('restart', { app: 'demo-app' }, { ts: Date.now() - 120000 }));
  await probar('verbo exec', 400, () => pedir('exec', { app: 'demo-app', cmd: 'id' }));
  await probar('inyección en app', 400, () => pedir('restart', { app: 'demo-app; rm -rf /' }));
  await probar('app desconocida', 404, () => pedir('restart', { app: 'no-existe' }));
  await probar('lines 9000', 400, () => pedir('logs', { app: 'demo-app', lines: 9000 }));
  await probar('cuerpo 9KB', 413, () => pedir('restart', { app: 'demo-app', x: 'a'.repeat(9000) }));

  // replay
  {
    const cuerpo = JSON.stringify({ app: 'demo-app' });
    const f = firmar(cuerpo);
    const a = await fetch(`${BASE}/api/v1/restart`, { method: 'POST', headers: { 'content-type': 'application/json', ...f }, body: cuerpo });
    const b = await fetch(`${BASE}/api/v1/restart`, { method: 'POST', headers: { 'content-type': 'application/json', ...f }, body: cuerpo });
    casos.push({ nombre: 'nonce repetido', esperado: 401, codigo: b.status, ok: b.status === 401, detalle: 'primera=' + a.status });
  }

  const ancho = Math.max(...casos.map((c) => c.nombre.length));
  for (const c of casos) console.log(`${(c.ok ? 'PASA' : 'FALLA').padEnd(6)} ${String(c.codigo).padEnd(4)} (esp ${String(c.esperado).padEnd(4)}) ${c.nombre.padEnd(ancho)}  ${c.detalle}`);
  const fallan = casos.filter((c) => !c.ok).length;
  console.log(`\n${casos.length - fallan}/${casos.length} pasan${fallan ? ' · ' + fallan + ' FALLAN' : ''}`);
  process.exit(fallan ? 1 : 0);
})();