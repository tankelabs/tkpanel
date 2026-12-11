'use strict';

// TKPanel v0.1 — interfaz de solo lectura sobre estado.json.
// Sin estilos en línea: la CSP del panel los bloquea, así que todo va por clases.

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const estado = { datos: null, filtro: 'todas', q: '', abierta: null, vista: 'panel' };

const NEGOCIOS = {
  privado: 'Privado', proyectos: 'Proyectos', bodega: 'Bodega',
  producto: 'Productos', ventas: 'Ventas', referencia: 'Referencia'
};

function bytes(n) {
  if (!n && n !== 0) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(0) + ' MB';
  return (n / 1073741824).toFixed(1) + ' GB';
}

function hace(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + ' s';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' h ' + (m % 60) + ' min';
  const d = Math.floor(h / 24);
  return d + ' d ' + (h % 24) + ' h';
}

function hora(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fecha(iso) {
  const d = new Date(iso);
  return d.toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const tramo = (pct) => Math.min(100, Math.max(0, Math.round(pct / 5) * 5));
const alto = (ms, max) => Math.min(8, Math.max(1, Math.round((ms / (max || 1)) * 8)));

function textoEstado(a) {
  if (a.estado === 'arriba') return { cls: 'arriba', txt: '● ' + (a.ms ? a.ms + ' ms' : 'ok') };
  if (a.estado === 'sin agente') return { cls: 'sin', txt: 'sin agente' };
  if (a.estado === 'sin respuesta') return { cls: 'nada', txt: 'sin respuesta' };
  return { cls: 'error', txt: '⚠ ' + (a.codigo || 'error') };
}

function tarjeta(a) {
  const e = textoEstado(a);
  const max = Math.max(1, ...a.historial.map((h) => h.ms || 1));
  const barras = (a.historial.length ? a.historial : Array.from({ length: 8 }, () => ({ ok: a.estado === 'arriba', ms: 1 })))
    .map((h) => `<s class="h${alto(h.ms, max)}${h.ok ? '' : ' f'}"></s>`).join('');

  const detalle = estado.abierta === a.id ? `
    <div class="det">
      <div><span>tipo</span><span>${esc(a.tipo)} · ${esc(a.origen)}</span></div>
      <div><span>sonda</span><span>${esc(a.probe)}</span></div>
      <div><span>responde</span><span>${a.codigo ? 'HTTP ' + a.codigo + ' · ' + bytes(a.bytes) : esc(a.error || '—')}</span></div>
      <div><span>título</span><span>${esc(a.titulo || '—')}</span></div>
      ${a.puerto ? `<div><span>puerto</span><span>${a.puerto}</span></div>` : ''}
    </div>` : '';

  return `<article class="app ${a.estado === 'sin agente' ? 'sinagente' : ''}" data-negocio="${esc(a.negocio)}">
    <div class="hd">
      <div class="ico">${esc(a.nombre.slice(0, 1).toUpperCase())}</div>
      <div><div class="nm">${esc(a.nombre)}</div><div class="biz">${esc(NEGOCIOS[a.negocio] || a.negocio)}</div></div>
      <div class="st ${e.cls}">${esc(e.txt)}</div>
    </div>
    <div class="meta">
      ${a.puerto ? `<span>${a.puerto}</span><span>·</span>` : ''}
      <span>${esc(a.tipo)}</span><span>·</span><span>${esc(a.acceso)}</span>
      <span class="spark">${barras}</span>
    </div>
    <div class="acts">
      ${a.abrir ? `<a class="btn pri" href="${esc(a.abrir)}">Abrir</a>` : `<span class="btn" title="Sin ruta publicada">Sin ruta</span>`}
      <button class="btn" data-det="${esc(a.id)}">Detalle</button>
    </div>
    ${detalle}
  </article>`;
}

function pintarPanel() {
  const d = estado.datos;
  if (!d) return;
  const m = d.metricas;

  $('#host').innerHTML = `<b>${esc(d.servidor.nombre)}</b> · ${esc(d.servidor.ip)}<br>agente v${esc(d.version)} · ${esc(hace(Date.now() - Date.parse(d.generado)))}`;
  $('#gen').textContent = 'estado: ' + fecha(d.generado);
  $('#sub').innerHTML = `Último sondeo hace <b>${esc(hace(Date.now() - Date.parse(d.generado)))}</b> · ${d.resumen.total} apps declaradas · se refresca cada 15 s`;

  const p = $('#pill');
  const ok = d.resumen.avisos === 0;
  p.className = 'pill ' + (ok ? 'ok' : 'w');
  $('#pill-txt').textContent = `${d.resumen.arriba} de ${d.resumen.total} responden`;

  const disco = m.disco;
  $('#kpis').innerHTML = `
    <div class="kpi"><div class="k">Aplicaciones</div><div class="v">${d.resumen.total}</div>
      <div class="m">${d.resumen.arriba} responden · ${d.resumen.sinAgente} sin agente</div></div>
    <div class="kpi"><div class="k">CPU</div><div class="v">${m.cpuPct == null ? '—' : m.cpuPct}<small>%</small></div>
      <div class="bar"><i class="w${tramo(m.cpuPct || 0)}"></i></div>
      <div class="m">carga ${m.carga[0]} · ${m.carga[1]} · ${m.carga[2]}</div></div>
    <div class="kpi"><div class="k">RAM</div><div class="v">${(m.ram.usado / 1073741824).toFixed(1)}<small>/${(m.ram.total / 1073741824).toFixed(0)} GB</small></div>
      <div class="bar"><i class="w${tramo(m.ram.pct)}${m.ram.pct > 80 ? ' w' : ''}"></i></div>
      <div class="m">${m.ram.pct}% en uso</div></div>
    <div class="kpi"><div class="k">Disco</div><div class="v">${disco ? Math.round(disco.usado / 1073741824) : '—'}<small>/ ${disco ? Math.round(disco.total / 1073741824) : '—'} GB</small></div>
      <div class="bar"><i class="w${tramo(disco ? disco.pct : 0)}${disco && disco.pct > 80 ? ' w' : ''}"></i></div>
      <div class="m">${disco ? disco.pct + '% · ' + bytes(disco.libre) + ' libres' : 'sin datos'}</div></div>
    <div class="kpi"><div class="k">Encendido</div><div class="v">${Math.floor(m.uptimeSeg / 86400)}<small>d</small></div>
      <div class="m">${m.cpus} vCPU · ${(m.ram.total / 1073741824).toFixed(0)} GB RAM</div></div>`;

  // avisos reales
  const fallos = d.apps.filter((a) => a.estado !== 'arriba' && a.estado !== 'sin agente');
  $('#avisos').innerHTML = fallos.length ? `<div class="box" id="aviso-box">
      <h3>Avisos abiertos <span>${fallos.length}</span></h3>
      ${fallos.map((a) => `<div class="act"><time>${esc(hora(d.generado))}</time>
        <div><div class="t">${esc(a.nombre)}: ${esc(a.estado)}</div>
        <div class="who">${esc(a.error || ('HTTP ' + (a.codigo || '?')))} · ${a.ms} ms</div></div></div>`).join('')}
    </div>` : '';

  // negocios
  const porNegocio = {};
  for (const a of d.apps) (porNegocio[a.negocio] ||= []).push(a);
  $('#negocios').innerHTML = Object.entries(porNegocio).map(([k, v]) =>
    `<div class="bk"><span class="i"></span>${esc(NEGOCIOS[k] || k)}<span>${v.length} app${v.length > 1 ? 's' : ''}</span></div>`).join('');

  $('#eventos').innerHTML = d.eventos.length
    ? d.eventos.slice(0, 8).map((e) => `<div class="act"><time>${esc(fecha(new Date(e.ts).toISOString()))}</time>
        <div><div class="t">${esc(e.tipo)}${e.app ? ' · ' + esc(e.app) : ''}</div>
        <div class="who">${esc(e.detalle || '')}</div></div></div>`).join('')
    : '<div class="pend">Sin eventos todavía.</div>';

  pintarGrid();
}

function pintarGrid() {
  const d = estado.datos;
  if (!d) return;
  let apps = d.apps;
  if (estado.filtro === 'sin') apps = apps.filter((a) => a.estado === 'sin agente');
  else if (estado.filtro !== 'todas') apps = apps.filter((a) => a.tipo === estado.filtro);
  if (estado.q) {
    const q = estado.q.toLowerCase();
    apps = apps.filter((a) => (a.nombre + ' ' + a.negocio + ' ' + a.desc).toLowerCase().includes(q));
  }
  // problemas primero, luego por negocio y nombre
  const peso = (a) => (a.estado === 'arriba' ? 2 : a.estado === 'sin agente' ? 3 : 1);
  apps = apps.slice().sort((x, y) => peso(x) - peso(y) || x.negocio.localeCompare(y.negocio) || x.nombre.localeCompare(y.nombre));
  $('#n-apps').textContent = apps.length + '/' + d.apps.length;
  $('#grid').innerHTML = apps.length ? apps.map(tarjeta).join('')
    : '<div class="pend">Ninguna app coincide con el filtro.</div>';
}

function pintarRegistro() {
  const d = estado.datos;
  if (!d) return;
  const filas = [];
  for (const a of d.apps) {
    const sin = a.estado === 'sin agente';
    for (const h of a.historial.slice(-6).reverse()) {
      filas.push({ ts: h.ts, app: a.nombre, codigo: sin ? '—' : (h.ok ? '200' : '—'), ms: h.ms, ok: h.ok, sin });
    }
  }
  filas.sort((x, y) => y.ts - x.ts);
  const etiqueta = (f) => f.sin
    ? '<span class="st sin">sin agente</span>'
    : (f.ok ? '<span class="st arriba">arriba</span>' : '<span class="st nada">fallo</span>');
  $('#n-sondeos').textContent = filas.length + ' filas';
  $('#tb-sondeos').innerHTML = filas.slice(0, 40).map((f) => `<tr>
      <td>${esc(fecha(new Date(f.ts).toISOString()))}</td>
      <td class="mono2">${esc(f.app)}</td>
      <td>${esc(f.codigo)}</td>
      <td>${f.sin ? '—' : f.ms + ' ms'}</td>
      <td>${etiqueta(f)}</td></tr>`).join('');
  $('#tb-eventos').innerHTML = d.eventos.length ? d.eventos.map((e) => `<tr>
      <td>${esc(fecha(new Date(e.ts).toISOString()))}</td>
      <td class="mono2">${esc(e.tipo)}</td>
      <td>${esc(e.app || '—')}</td>
      <td class="mono2">${esc(e.detalle || '')}</td></tr>`).join('')
    : '<tr><td colspan="4">Sin eventos.</td></tr>';
}

function pintarTodo() {
  pintarPanel();
  pintarRegistro();
}

async function cargar() {
  try {
    const r = await fetch('estado.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    estado.datos = await r.json();
    pintarTodo();
  } catch (e) {
    $('#pill').className = 'pill w';
    $('#pill-txt').textContent = 'sin estado.json';
    $('#sub').textContent = 'No se pudo leer estado.json: ' + e.message + '. Ejecuta agente.mjs en el servidor.';
  }
}

// --- eventos de interfaz ---
document.addEventListener('click', (ev) => {
  const nav = ev.target.closest('[data-vista]');
  if (nav) {
    estado.vista = nav.dataset.vista;
    document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b === nav));
    for (const v of ['panel', 'registro', 'acerca']) $('#' + v).hidden = v !== estado.vista;
    return;
  }
  const chip = ev.target.closest('[data-f]');
  if (chip) {
    estado.filtro = chip.dataset.f;
    document.querySelectorAll('#filtros .chip').forEach((c) => c.classList.toggle('on', c === chip));
    pintarGrid();
    return;
  }
  const det = ev.target.closest('[data-det]');
  if (det) {
    const id = det.dataset.det;
    estado.abierta = estado.abierta === id ? null : id;
    pintarGrid();
    return;
  }
  if (ev.target.closest('#refrescar')) cargar();
});

$('#q')?.addEventListener('input', (ev) => {
  estado.q = ev.target.value.trim();
  pintarGrid();
});

cargar();
setInterval(cargar, 15000);