// Prueba de copias y restauración contra un agente en marcha.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const BASE = process.argv[2] || 'http://127.0.0.1:8799/api/v1/';
const SECRETO = fs.readFileSync(process.argv[3], 'utf8').trim();
const DATOS = process.argv[4];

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

let pasan = 0;
let fallan = 0;
function comprobar(nombre, ok, detalle = '') {
  if (ok) { pasan += 1; console.log('PASA  ', nombre.padEnd(34), detalle); }
  else { fallan += 1; console.log('FALLA ', nombre.padEnd(34), detalle); }
}

(async () => {
  const app = 'demo-app';
  await verbo('up', { app }); // el doble de Docker arranca limpio en cada corrida

  // 1. Copia con el contenedor corriendo: permitida (no toca el contenedor).
  const b1 = await verbo('backup', { app });
  comprobar('copia con la app arriba', b1.codigo === 200 && b1.json.ficheros === 3, `${b1.codigo} ficheros=${b1.json.ficheros}`);

  const id = b1.json.id;
  const archivo = path.join(process.argv[5] || '/var/tkpanel/copias', app, id, 'datos.tar.gz');
  comprobar('el archivo existe', fs.existsSync(archivo), archivo);
  comprobar('trae hash', /^[a-f0-9]{64}$/.test(b1.json.sha256 || ''), (b1.json.sha256 || '').slice(0, 12));
  const dueno = (b1.json.propietarios || [])[0] || {};
  comprobar('guarda el dueño original', dueno.uid === process.getuid(), `uid=${dueno.uid} gid=${dueno.gid}`);

  // 2. Listado
  const l = await verbo('copias', { app });
  comprobar('listado de copias', l.codigo === 200 && l.json.copias.some((c) => c.id === id), `${l.json.copias.length} copias`);

  // 3. Restaurar con el contenedor arriba: se niega.
  const r1 = await verbo('restore', { app, backup_id: id });
  comprobar('restaurar con la app arriba → 409', r1.codigo === 409, (r1.json.error || '').slice(0, 48));

  // 4. Se estropea el dato y se baja la app.
  fs.writeFileSync(path.join(DATOS, 'a.txt'), 'MAL\n');
  fs.rmSync(path.join(DATOS, 'sub', 'c.txt'));
  await verbo('down', { app });

  // 5. Restaurar
  const r2 = await verbo('restore', { app, backup_id: id });
  const vuelto = fs.readFileSync(path.join(DATOS, 'a.txt'), 'utf8');
  comprobar('restaurar con la app parada', r2.codigo === 200, `${r2.codigo} ${r2.json.ms} ms`);
  comprobar('devuelve el dueño', r2.json.propietario === 'devuelto', r2.json.propietario || '');
  comprobar('el contenido volvió', vuelto.includes('bueno'), JSON.stringify(vuelto.trim()));
  comprobar('el borrado volvió', fs.existsSync(path.join(DATOS, 'sub', 'c.txt')));
  comprobar('lo anterior se conserva', fs.existsSync((r2.json.anteriores || [])[0] || '/no'), (r2.json.anteriores || [])[0] || '');

  // 6. Id inválido y copia inexistente
  const r3 = await verbo('restore', { app, backup_id: 'bk-00000000-000000' });
  comprobar('copia inexistente → 404', r3.codigo === 404, r3.json.error || '');
  const r4 = await verbo('restore', { app, backup_id: 'esto-no-es-un-id' });
  comprobar('id con formato raro → 400', r4.codigo === 400, r4.json.error || '');

  // 7. Archivo alterado: el hash lo detecta
  fs.appendFileSync(archivo, 'basura');
  const r5 = await verbo('restore', { app, backup_id: id });
  comprobar('copia dañada → 409', r5.codigo === 409 && /hash/.test(r5.json.error || ''), r5.json.error || '');

  console.log(`\n${pasan}/${pasan + fallan} pasan`);
  process.exit(fallan ? 1 : 0);
})();
