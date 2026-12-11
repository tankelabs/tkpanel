// Cliente firmado de prueba contra un agente en marcha.
//   node cliente-firmado.cjs <base> <ruta-secreto> [app]
const fs = require('node:fs');
const crypto = require('node:crypto');

const BASE = (process.argv[2] || 'http://127.0.0.1:8791/api/v1/').replace(/\/?$/, '/');
const SECRETO = fs.readFileSync(process.argv[3] || './secret', 'utf8').trim();
const APP = process.argv[4] || 'demo-app';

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

(async () => {
  for (const [nombre, v, c] of [
    ['ps', 'ps', { app: APP }],
    ['health', 'health', { app: APP }],
    ['logs 3', 'logs', { app: APP, lines: 3 }]
  ]) {
    const { codigo, json } = await verbo(v, c);
    console.log(nombre.padEnd(8) + ' ' + codigo + '  ' + JSON.stringify(json).slice(0, 200));
  }
})();
