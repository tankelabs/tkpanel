// TKPanel v0.1 · agente de sondeo (solo lectura). Licencia: AGPL-3.0.
// Lee catalogo.json, comprueba cada app con una petición HTTP real, guarda historial
// en SQLite y escribe estado.json que consume la interfaz.
// No ejecuta comandos del sistema, no habla con Docker y no modifica ninguna app.
//
//   node agente.mjs                        → bucle cada 30 s
//   node agente.mjs --una                  → una sola pasada
//   node agente.mjs --dir ../panel         → escribe estado.json y la base en ../panel
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// Ruta de salida y catálogo configurables:
//   node agente.mjs --dir ../panel --catalogo ../catalogo.ejemplo.json
const arg = (nombre, porDefecto) => {
  const i = process.argv.indexOf(nombre);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
};
const DIR = path.resolve(arg('--dir', path.dirname(fileURLToPath(import.meta.url))));
const CATALOGO = path.resolve(arg('--catalogo', path.join(DIR, 'catalogo.json')));
const ESTADO = path.join(DIR, 'estado.json');
const PREV = path.join(DIR, '.prev.json');
const DB = path.join(DIR, 'tkpanel.db');
const TIMEOUT = 2500;
const INTERVALO = 30_000;

const db = new DatabaseSync(DB);
db.exec(`
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS sondeos(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL, app TEXT NOT NULL, ok INTEGER NOT NULL,
    codigo INTEGER, ms INTEGER, bytes INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_sondeos_app ON sondeos(app, ts DESC);
  CREATE TABLE IF NOT EXISTS eventos(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL, tipo TEXT NOT NULL, app TEXT, detalle TEXT
  );
`);

const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function cpu() {
  const l = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  const [u, n, s, i, io, irq, sirq, steal] = l;
  return { total: u + n + s + i + io + irq + sirq + steal, idle: i + io };
}

function metricas() {
  const ahora = cpu();
  const prev = leer(PREV);
  let uso = null;
  if (prev && prev.total && ahora.total > prev.total) {
    const dt = ahora.total - prev.total;
    const di = ahora.idle - prev.idle;
    uso = Math.max(0, Math.min(100, (1 - di / dt) * 100));
  }
  fs.writeFileSync(PREV, JSON.stringify(ahora));

  const mem = {};
  for (const linea of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) {
    const m = linea.match(/^(\w+):\s+(\d+)/);
    if (m) mem[m[1]] = Number(m[2]) * 1024;
  }
  const [carga1, carga5, carga15] = fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/).slice(0, 3).map(Number);
  const upSeg = Math.floor(Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]));

  let disco = null;
  try {
    const st = fs.statfsSync('/opt/data');
    const total = st.blocks * st.bsize;
    const libre = st.bavail * st.bsize;
    disco = { total, usado: total - libre, libre, pct: Math.round(((total - libre) / total) * 100) };
  } catch { /* sin statfs */ }

  return {
    cpuPct: uso === null ? null : Math.round(uso * 10) / 10,
    carga: [carga1, carga5, carga15],
    ram: {
      total: mem.MemTotal || 0,
      usado: (mem.MemTotal || 0) - (mem.MemAvailable || 0),
      disponible: mem.MemAvailable || 0,
      pct: mem.MemTotal ? Math.round((1 - mem.MemAvailable / mem.MemTotal) * 100) : 0
    },
    disco,
    uptimeSeg: upSeg,
    cpus: fs.readFileSync('/proc/cpuinfo', 'utf8').split('\n').filter((l) => l.startsWith('processor')).length
  };
}

async function sondear(app) {
  const t0 = performance.now();
  try {
    const ctl = new AbortController();
    const tid = setTimeout(() => ctl.abort(), TIMEOUT);
    const r = await fetch(app.probe, { signal: ctl.signal, redirect: 'manual' });
    clearTimeout(tid);
    const cuerpo = await r.text().catch(() => '');
    const ms = Math.round(performance.now() - t0);
    const titulo = (cuerpo.match(/<title>([^<]{0,90})<\/title>/i) || [])[1] || null;
    return {
      estado: r.status < 400 ? 'arriba' : 'error',
      codigo: r.status,
      ms,
      bytes: Buffer.byteLength(cuerpo),
      titulo: titulo ? titulo.trim() : null
    };
  } catch (e) {
    return {
      estado: 'sin respuesta',
      codigo: null,
      ms: Math.round(performance.now() - t0),
      bytes: 0,
      titulo: null,
      error: e.name === 'AbortError' ? 'tiempo agotado' : 'no conecta'
    };
  }
}

async function pasada() {
  const meta = leer(CATALOGO);
  if (!meta) throw new Error('catalogo.json ilegible');
  const ahora = Date.now();
  const guardar = db.prepare('INSERT INTO sondeos(ts,app,ok,codigo,ms,bytes) VALUES(?,?,?,?,?,?)');
  const apps = [];

  for (const app of meta.apps) {
    const sinAgente = app.origen === 'docker';
    const res = sinAgente
      ? { estado: 'sin agente', codigo: null, ms: 0, bytes: 0, titulo: null, error: app.nota || 'requiere agente v0.4' }
      : await sondear(app);
    guardar.run(ahora, app.id, res.estado === 'arriba' ? 1 : 0, res.codigo, res.ms, res.bytes);

    const hist = db.prepare('SELECT ts, ok, ms FROM sondeos WHERE app=? ORDER BY ts DESC LIMIT 24').all(app.id).reverse();
    apps.push({
      ...app,
      ...res,
      historial: hist.map((h) => ({ ts: h.ts, ok: h.ok, ms: h.ms })),
      arribaDesde: primerFallo(hist) ?? null
    });
  }

  const resumen = {
    total: apps.length,
    arriba: apps.filter((a) => a.estado === 'arriba').length,
    avisos: apps.filter((a) => a.estado !== 'arriba' && a.estado !== 'sin agente').length,
    sinAgente: apps.filter((a) => a.estado === 'sin agente').length
  };
  registrar('sondeo', null, `${resumen.arriba}/${resumen.total} arriba · ${resumen.avisos} aviso(s)`);
  const eventos = db.prepare(`SELECT * FROM eventos ORDER BY ts DESC LIMIT 12`).all();

  const estado = {
    generado: new Date(ahora).toISOString(),
    version: '0.1',
    servidor: meta.servidor,
    metricas: metricas(),
    apps,
    eventos,
    resumen
  };

  const tmp = ESTADO + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(estado, null, 1));
  fs.renameSync(tmp, ESTADO);
  return estado.resumen;
}

// Segundos que lleva consecutivamente arriba, mirando hacia atrás en el historial.
function primerFallo(hist) {
  if (!hist.length || !hist[hist.length - 1].ok) return null;
  let inicio = hist[hist.length - 1].ts;
  for (let i = hist.length - 1; i >= 0; i--) {
    if (!hist[i].ok) return inicio;
    inicio = hist[i].ts;
  }
  return null;
}

function registrar(tipo, app, detalle) {
  db.prepare('INSERT INTO eventos(ts,tipo,app,detalle) VALUES(?,?,?,?)')
    .run(Date.now(), tipo, app ?? null, detalle ?? null);
}

cpu(); // primera lectura de CPU: sirve de referencia para el primer porcentaje

if (process.argv.includes('--una')) {
  const r = await pasada();
  console.log(JSON.stringify(r));
  db.close();
} else {
  registrar('inicio', null, 'agente v0.1 · sondeo cada 30 s');
  const ciclo = async () => {
    try {
      const r = await pasada();
      console.log(new Date().toISOString(), JSON.stringify(r));
    } catch (e) {
      console.error('fallo en la pasada:', e.message);
      try { registrar('error', null, e.message.slice(0, 180)); } catch {}
    }
  };
  await ciclo();
  setInterval(ciclo, INTERVALO);
}