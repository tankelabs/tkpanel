'use strict';

// TKPanel — interfaz del panel. La versión vive en un solo sitio: PANEL_VERSION.
const PANEL_VERSION = '0.9.0';
// Sin estilos en línea: la CSP del panel los bloquea, así que todo va por clases.

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const estado = { datos: null, filtro: 'todas', q: '', abierta: null, vista: 'resumen', hoja: null, agente: false, sesion: null };
const VISTAS = ['resumen', 'contenedores', 'aplicaciones', 'enlaces', 'ajustes', 'directorio', 'acerca'];
let subAjustes = 'panel';

// Etiquetas legibles de la categoría de cada app (campo «categoria» en el catálogo).
// Se acepta el nombre antiguo «negocio» para entradas sin migrar.
const CATEGORIAS = {
  negocio: 'Negocio', personal: 'Personal', privado: 'Privado', proyectos: 'Proyectos',
  bodega: 'Bodega', producto: 'Productos', ventas: 'Ventas', referencia: 'Referencia',
  contenido: 'Contenido', otro: 'Otro'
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
  if (a.estado === 'sin agente') {
    // Un contenedor del host ya tiene agente: se dice, en vez de dejarlo como
    // «sin agente» para siempre porque el sondeo HTTP no lo alcanza.
    if (a.gestion === 'host' && estado.agente === true) return { cls: 'arriba', txt: 'con agente' };
    return { cls: 'sin', txt: 'sin agente' };
  }
  if (a.estado === 'sin respuesta') return { cls: 'nada', txt: 'sin respuesta' };
  return { cls: 'error', txt: '⚠ ' + (a.codigo || 'error') };
}

const a_nombre = (id) => (estado.datos?.apps || []).find((a) => a.id === id)?.nombre || id;

const haceTiempo = (ts) => {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
};

// Estado de copia de una app, según lo que reporta el agente.
function copiaDe(id) {
  const c = (estado.salud?.apps || []).find((x) => x.id === id);
  if (!c) return null;
  const creada = c.ultima ? Date.parse(c.ultima.creada) : 0;
  if (c.fallo && c.fallo.ts > creada) return { cls: 'bad', txt: 'copia falló' };
  if (!c.ultima) return null;
  const edad = Date.now() - creada;
  return { cls: edad > 36 * 3600e3 ? 'warn' : 'ok', txt: 'copia ' + haceTiempo(creada) };
}

function tarjeta(a) {
  const e = textoEstado(a);
  const max = Math.max(1, ...a.historial.map((h) => h.ms || 1));
  const barras = (a.historial.length ? a.historial : Array.from({ length: 8 }, () => ({ ok: a.estado === 'arriba', ms: 1 })))
    .map((h) => `<s class="h${alto(h.ms, max)}${h.ok ? '' : ' f'}"></s>`).join('');

  const detalle = estado.abierta === a.id ? `
    <div class="det">
      <div><span>tipo</span><span>${esc(a.tipo)} · ${esc(a.origen)}</span></div>
      <div><span>abre</span><span>${esc(a.abrir || '—')}</span></div>
      <div><span>sonda</span><span>${esc(a.probe)}</span></div>
      <div><span>responde</span><span>${a.codigo ? 'HTTP ' + a.codigo + ' · ' + bytes(a.bytes) : esc(a.error || '—')}</span></div>
      <div><span>título</span><span>${esc(a.titulo || '—')}</span></div>
      ${a.puerto ? `<div><span>puerto</span><span>${a.puerto}</span></div>` : ''}
    </div>` : '';

  return `<article class="app ${(a.estado === 'sin agente' && !(a.gestion === 'host' && estado.agente === true)) ? 'sinagente' : ''}" data-categoria="${esc(a.categoria || a.negocio || '')}">
    <div class="hd">
      <div class="ico">${esc(a.nombre.slice(0, 1).toUpperCase())}</div>
      <div><div class="nm">${esc(a.nombre)}</div><div class="biz">${esc(CATEGORIAS[a.categoria || a.negocio] || a.categoria || a.negocio || '')}</div></div>
      <div class="st ${e.cls}">${esc(e.txt)}</div>
    </div>
    <div class="meta">
      ${a.puerto ? `<span>${a.puerto}</span><span>·</span>` : ''}
      <span>${esc(a.tipo)}</span><span>·</span><span>${esc(a.acceso)}</span>
      ${(() => { const c = copiaDe(a.id); return c ? `<span class="copia ${c.cls}">${esc(c.txt)}</span>` : ''; })()}
      <span class="spark">${barras}</span>
    </div>
    <div class="acts">
      ${a.abrir ? `<a class="btn pri" href="${esc(a.abrir)}">Abrir</a>` : `<span class="btn" title="Sin ruta publicada">Sin ruta</span>`}
      <button class="btn" data-det="${esc(a.id)}">Detalle</button>
      <button class="btn" data-accion="${esc(a.id)}">Acción</button>
    </div>
    ${detalle}
  </article>`;
}

// Un solo sitio para la versión del panel; la del agente se pregunta al agente.
async function cargarVersiones() {
  document.querySelectorAll('[data-v-panel]').forEach((el) => { el.textContent = PANEL_VERSION; });
  try {
    const r = await fetch('/api/tkpanel/estado', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return;
    const j = await r.json();
    if (j.version) estado.vAgente = j.version;
  } catch {}
  document.querySelectorAll('[data-v-agente]').forEach((el) => {
    el.textContent = estado.vAgente ? 'agente ' + estado.vAgente : 'agente —';
  });
}

function pintarPanel() {
  const d = estado.datos;
  if (!d) return;
  const m = d.metricas;

  $('#host').innerHTML = `<b>${esc(d.servidor.nombre)}</b> · ${esc(d.servidor.ip)}<br><span data-v-agente>${estado.vAgente ? 'agente ' + esc(estado.vAgente) : 'agente —'}</span> · ${esc(hace(Date.now() - Date.parse(d.generado)))}`;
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
  const copFallos = (estado.salud?.apps || []).filter((c) => {
    const creada = c.ultima ? Date.parse(c.ultima.creada) : 0;
    return c.fallo && c.fallo.ts > creada;
  });
  const bloqueCopias = copFallos.length ? `<div class="box mt" id="aviso-copias">
      <h3>Copia con problemas <span>${copFallos.length}</span></h3>
      ${copFallos.map((c) => `<div class="act"><time>${esc(hora(c.fallo.ts))}</time>
        <div><div class="t">${esc(a_nombre(c.id))}</div>
        <div class="who">${esc(c.fallo.detalle || 'error sin detalle')}</div></div></div>`).join('')}
    </div>` : '';

  $('#avisos').innerHTML = (fallos.length ? `<div class="box" id="aviso-box">
      <h3>Avisos abiertos <span>${fallos.length}</span></h3>
      ${fallos.map((a) => `<div class="act"><time>${esc(hora(d.generado))}</time>
        <div><div class="t">${esc(a.nombre)}: ${esc(a.estado)}</div>
        <div class="who">${esc(a.error || ('HTTP ' + (a.codigo || '?')))} · ${a.ms} ms</div></div></div>`).join('')}
    </div>` : '') + bloqueCopias;

  // «Por negocio» y el registro antiguo salieron del Resumen: el resumen es
  // estado, avisos, acciones y alcance. Los negocios van en cada tarjeta.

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
    apps = apps.filter((a) => (a.nombre + ' ' + (a.categoria || a.negocio || '') + ' ' + a.desc).toLowerCase().includes(q));
  }
  // problemas primero, luego por categoría y nombre
  const peso = (a) => (a.estado === 'arriba' ? 2 : a.estado === 'sin agente' ? 3 : 1);
  apps = apps.slice().sort((x, y) => peso(x) - peso(y) || (x.categoria || x.negocio || '').localeCompare(y.categoria || y.negocio || '') || x.nombre.localeCompare(y.nombre));
  $('#n-apps').textContent = apps.length + '/' + d.apps.length;
  $('#grid').innerHTML = apps.length ? apps.map(tarjeta).join('')
    : '<div class="pend">Ninguna app coincide con el filtro.</div>';
}

// ---------- Registro legible ----------
// Dos listas: acciones (lo que se pidió) y sucesos (lo que pasó solo).
const VERBO_LEGIBLE = {
  ps: 'Estado', logs: 'Registros', restart: 'Reiniciar', up: 'Iniciar', down: 'Detener',
  backup: 'Copia', restore: 'Restaurar', copias: 'Listar copias', foto: 'Foto',
  recrear: 'Recrear', health: 'Salud', contenedores: 'Listar contenedores', deploy: 'Desplegar'
};

function hora(iso) {
  try { return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { return '—'; }
}

function duracion(seg) {
  if (seg < 60) return seg + ' s';
  if (seg < 3600) return Math.round(seg / 60) + ' min';
  return Math.round(seg / 3600) + ' h';
}

async function cargarRegistro() {
  if (!$('#caja-registro-lista')) return;
  try {
    const { codigo, json } = await post('registro', { dias: 7 });
    if (codigo === 401 || codigo === 403) { estado.sesion = false; throw new Error('sesión cerrada'); }
    if (codigo >= 400) throw new Error(json.error || codigo);
    estado.registro = json;
  } catch {
    estado.registro = null;
  }
  pintarRegistroLegible();
  if (estado.vista === 'copias') pintarCopias();
}

// Agrupa la misma acción repetida en menos de cinco minutos, aunque se cruce
// con otras: el panel alterna «contenedores» y «copias», así que agrupar solo
// los seguidos no plegaba nada.
function agruparRegistro(filas, topeMin = 5) {
  const porClave = new Map();
  for (const f of filas) {
    const clave = [f.verbo || f.tipo, f.app || '', f.resultado || '', f.tipo || ''].join('|');
    if (!porClave.has(clave)) porClave.set(clave, []);
    porClave.get(clave).push(f);
  }
  const grupos = [];
  for (const [clave, lista] of porClave) {
    let g = null;
    for (const f of lista) {
      const t = new Date(f.ts).getTime();
      if (g && Math.abs(g.ultima - t) <= topeMin * 60000) {
        g.veces += 1;
        g.ultima = t;
        g.desde = Math.min(g.desde, t);
        g.hasta = Math.max(g.hasta, t);
      } else {
        g = { clave, f, veces: 1, desde: t, hasta: t, ultima: t };
        grupos.push(g);
      }
    }
  }
  return grupos.sort((a, b) => b.hasta - a.hasta);
}

function diaDe(iso) {
  const d = new Date(iso);
  const hoy = new Date();
  const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((dia(hoy) - dia(d)) / 86400000);
  if (dif === 0) return 'Hoy';
  if (dif === 1) return 'Ayer';
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

const HORA = (ts) => { try { return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return '—'; } };
const HORA_CORTA = (ts) => { try { return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; } };
const origenLegible = (o) => { const x = (o || '').replace('::ffff:', ''); return /^(127\.|172\.|::1|localhost)/.test(x) ? 'panel' : x; };

function filaAccion(g) {
  const f = g.f;
  const mal = f.resultado !== 'ok';
  return `<div class="reg-fila ${mal ? 'mal' : ''}">
    <time>${esc(HORA(f.ts))}</time>
    <div><b>${esc(VERBO_LEGIBLE[f.verbo] || f.verbo)}</b> ${esc(f.app || '')}${g.veces > 1 ? ` <span class="veces">×${g.veces}</span>` : ''}
      <span class="det">${esc(mal ? (f.detalle || f.resultado) : (f.detalle || 'hecho'))}</span></div>
    <span class="origen">${esc(origenLegible(f.origen))}</span></div>`;
}

function filaAuto(g) {
  const f = g.f;
  const rango = g.veces > 1 ? `de ${esc(HORA_CORTA(g.desde))} a ${esc(HORA_CORTA(g.hasta))}` : esc(HORA(f.ts));
  return `<div class="reg-fila auto">
    <time>${esc(HORA(f.ts))}</time>
    <div><b>${esc(VERBO_LEGIBLE[f.verbo] || f.verbo)}</b> ${esc(f.app || '')}
      ${g.veces > 1 ? `<span class="veces">×${g.veces}</span> <span class="det">${rango}</span>` : '<span class="det">automático</span>'}</div>
    <span class="origen">${esc(origenLegible(f.origen))}</span></div>`;
}

function filaSuceso(g) {
  const s = g.f;
  const caida = s.tipo === 'caida';
  const texto = caida
    ? `dejó de responder (${s.motivo || 'sin motivo'})`
    : `volvió a responder · estuvo ${duracion(s.caidoSeg || 0)} caído`;
  const causa = caida && s.causa ? `<span class="causa">${esc(s.causa)}</span>` : '';
  return `<div class="reg-fila ${caida ? 'mal' : 'ok'}">
    <time>${esc(HORA(s.ts))}</time>
    <div><b>${esc(s.nombre || s.app)}</b> ${esc(texto)}${causa}</div>
    <span class="origen">${s.tipo}</span></div>`;
}

// Lista con días: Hoy y Ayer abiertos, los demás plegados.
function listaPorDias(grupos, pintar) {
  const dias = new Map();
  for (const g of grupos) {
    const k = diaDe(g.f.ts);
    if (!dias.has(k)) dias.set(k, []);
    dias.get(k).push(g);
  }
  return Array.from(dias.entries()).map(([dia, lista], i) => {
    const abierto = i === 0 ? 'open' : '';
    return `<details class="reg-dia" ${abierto}><summary>${esc(dia)} <span class="n">${lista.reduce((s, g) => s + g.veces, 0)}</span></summary>
      <div class="reg-lista">${lista.map(pintar).join('')}</div></details>`;
  }).join('');
}

function pintarRegistroLegible() {
  const r = estado.registro;
  const caja = $('#caja-registro-lista');
  if (!caja) return;
  if (!r) {
    caja.innerHTML = estado.sesion === false
      ? '<div class="pend">La sesión del panel está cerrada. <a href="/">Entra de nuevo</a> para ver el registro.</div>'
      : '<div class="pend">No se pudo leer el registro del agente. Comprueba que el agente esté activo.</div>';
    return;
  }
  const acciones = (r.acciones || []).slice().reverse();
  const sucesos = (r.sucesos || []).slice().reverse();
  const manuales = acciones.filter((a) => !a.auto);
  const autos = acciones.filter((a) => a.auto);

  const gManual = agruparRegistro(manuales);
  const gAutos = agruparRegistro(autos);
  const gSucesos = agruparRegistro(sucesos);

  const html = [`<details open class="reg-sec"><summary>Acciones <span class="n">${manuales.length}</span></summary>
    <div class="reg-lista">${gManual.length ? listaPorDias(gManual, filaAccion) : '<div class="pend">Sin acciones en 7 días.</div>'}</div>
    ${autos.length ? `<details class="reg-auto"><summary>${autos.length} lecturas automáticas <span class="n">${gAutos.length} grupos</span></summary>
      <p class="reg-nota">El panel las hace solo al refrescar. Están ocultas porque no las pide nadie; quedan guardadas por si hay que revisar quién miró.</p>
      <div class="reg-lista">${listaPorDias(gAutos, filaAuto)}</div></details>` : ''}
  </details>`,
  `<details ${sucesos.length ? 'open' : ''} class="reg-sec"><summary>Sucesos <span class="n">${sucesos.length}</span></summary>
    <div class="reg-lista">${gSucesos.length ? listaPorDias(gSucesos, filaSuceso) : '<div class="pend">Sin caídas ni vueltas. Todo ha estado arriba.</div>'}</div>
  </details>`].join('');
  caja.innerHTML = html;
}

function pintarRegistro() {
  // Vista antigua (sondeos en tabla). Se conserva solo como respaldo: la nueva
  // es cargarRegistro(), con acciones y sucesos.
  const d = estado.datos;
  if (!d || !$('#tb-sondeos')) return;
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

// Ajustes con subsecciones: Panel (por defecto), Copias, Registro y Acceso.
function abrirSubAjustes(n) {
  subAjustes = n;
  document.querySelectorAll('#sub-ajustes [data-sub]').forEach((b) => b.classList.toggle('on', b.dataset.sub === n));
  for (const s of ['panel', 'copias', 'registro', 'acceso']) {
    const el = $('#sub-' + s);
    if (el) el.hidden = s !== n;
  }
  if (n === 'panel') pintarAjustes();
  else if (n === 'copias') { pintarCopias(); cargarRegistro(); }
  else if (n === 'registro') cargarRegistro();
  else if (n === 'acceso') pintarAcceso();
}

function pintarTodo() {
  pintarPanel();
  pintarRegistro();
  if (estado.vista === 'ajustes') {
    if (subAjustes === 'copias') pintarCopias();
    else if (subAjustes === 'acceso') pintarAcceso();
    else if (subAjustes === 'panel') pintarAjustes();
  }
}

async function cargar() {
  try {
    // Una sola verdad: el catálogo dice qué hay y el agente real dice cómo está.
    // Antes lo escribía un sondeador aparte (agente.mjs) en estado.json.
    const [cat, resp] = await Promise.all([
      fetch('catalogo.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/tkpanel/estado?t=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' }).catch(() => null)
    ]);
    // Sesión del panel cerrada: no hay nada que leer y se dice, en vez de enseñar
    // la última foto guardada como si fuera actual.
    if (resp && (resp.status === 401 || resp.status === 403)) { sesionCerrada(); return; }
    const est = resp && resp.ok ? await resp.json().catch(() => null) : null;
    if (est && est.version) estado.vAgente = est.version;
    if (!est || !est.panel) throw new Error('el agente no responde');
    estado.sesion = true;

    const p = est.panel;
    const catalogo = cat && Array.isArray(cat.apps) ? cat.apps : [];
    const apps = catalogo.map((a) => {
      const vivo = p.apps && p.apps[a.id];
      const historial = (p.historial && p.historial[a.id]) || [];
      if (!vivo) return { ...a, estado: 'sin agente', codigo: null, ms: 0, error: 'el agente no sondea esta app', historial: [], bytes: 0, titulo: null };
      return { ...a, estado: vivo.estado, codigo: vivo.codigo, ms: vivo.ms, error: vivo.error,
        historial, bytes: 0, titulo: null };
    });
    const arriba = apps.filter((a) => a.estado === 'arriba').length;
    const sinAgente = apps.filter((a) => a.estado === 'sin agente').length;
    estado.datos = {
      generado: p.generado,
      servidor: p.servidor || { nombre: '', ip: '' },
      metricas: p.metricas,
      apps,
      eventos: [],
      resumen: { total: apps.length, arriba, avisos: apps.length - arriba - sinAgente, sinAgente }
    };
    pintarTodo();
    pintarDeclaradas();
  } catch (e) {
    $('#pill').className = 'pill w';
    $('#pill-txt').textContent = 'sin datos del agente';
    $('#sub').textContent = 'No se pudo leer el estado del agente: ' + e.message + '.';
  }
}

// La sesión del panel caducó: se avisa y se ofrece volver a entrar, sin pintar
// datos viejos que ya no son ciertos.
function sesionCerrada() {
  estado.sesion = false;
  estado.datos = null;
  estado.registro = null;
  const pill = $('#pill');
  if (pill) { pill.className = 'pill w'; $('#pill-txt').textContent = 'sesión cerrada'; }
  const sub = $('#sub');
  if (sub) sub.innerHTML = 'La sesión del panel está cerrada. <a href="/">Entra de nuevo</a> para ver el estado.';
  const k = $('#kpis'); if (k) k.innerHTML = '';
  const av = $('#avisos'); if (av) av.innerHTML = '';
  const g = $('#grid'); if (g) g.innerHTML = '<div class="pend">La sesión está cerrada. <a href="/">Entra al panel</a>.</div>';
  const lc = $('#lista-contenedores'); if (lc) lc.innerHTML = '';
  const sec = $('#sect-contenedores'); if (sec) sec.hidden = true;
  const act = $('#acciones'); if (act) act.innerHTML = '<div class="pend">La sesión del panel está cerrada. <a href="/">Entra al panel</a> para ver y ejecutar acciones.</div>';
  const ea = $('#estado-agente'); if (ea) ea.textContent = 'sin sesión';
}

// Cursos: se leen del manifiesto que publica Trail. Si no hay, se dice.
async function cargarCursos() {
  const nota = $('#curso-nota');
  const lista = $('#lista-cursos');
  const n = $('#n-cursos');
  if (!lista) return;
  try {
    // Dos caminos: el manifiesto vivo del panel y una copia junto a esta página.
    // Algunos orígenes no exponen /trail/, así que la copia es el respaldo.
    let r = null;
    let fallo = '';
    // Orden: manifiesto al lado de Trail, copia junto a esta página, y la API
    // (que sirve el mismo manifiesto aunque /trail sea una copia sin él).
    for (const ruta of ['/trail/cursos.json', './cursos.json', '../cursos.json', '/cursos.json', '/trail/api/cursos', '/trail/api/boards']) {
      try {
        const x = await fetch(ruta + '?t=' + Date.now(), { cache: 'no-store' });
        if (x.ok) { r = x; break; }
        fallo = ruta + ' → HTTP ' + x.status;
      } catch (e) {
        fallo = ruta + ' → ' + e.message;
      }
    }
    if (!r) throw new Error('sin manifiesto de cursos (' + fallo + ')');
    const datos = await r.json();
    const cursos = datos.cursos || (datos.boards || []).filter((b) => b.mode === 'course')
      .map((b) => ({ key: b.key, title: b.title, modulos: 0, practicas: b.nodes, hechas: 0, pct: 0 }));
    n.textContent = cursos.length;
    if (!cursos.length) {
      nota.textContent = 'Todavía no hay ningún tablero en modo curso.';
      nota.hidden = false;
      lista.innerHTML = '';
      return;
    }
    nota.hidden = true;
    estado.cursos = cursos;
    estado.filtro = estado.filtro || 'todos';
    estado.busqueda = estado.busqueda || '';
    // Con pocos cursos la barra sobra; a partir de ocho, buscar y filtrar ahorra scroll.
    const barra = $('#cursos-barra');
    if (barra) barra.hidden = cursos.length < 8;
    pintarTagsCursos();
    pintarListaCursos();
  } catch (e) {
    n.textContent = '—';
    nota.hidden = false;
    nota.textContent = 'No pude leer los cursos: ' + e.message + '.';
    lista.innerHTML = '';
  }
}




// Chips de materia: se arman solos con las etiquetas que declaren los cursos.
function pintarTagsCursos() {
  const caja = $('#cursos-filtros');
  if (!caja) return;
  const TIPOS = [['ruta', 'Ruta completa'], ['destreza', 'Destreza'], ['desde-cero', 'Desde cero'], ['buenas-practicas', 'Buenas prácticas']];
  const tipos = TIPOS.filter(([v]) => (estado.cursos || []).some((c) => c.tipo === v));
  const materias = [...new Set((estado.cursos || []).flatMap((c) => c.materia || []))].sort();
  const estados = [['todos', 'Todos'], ['encurso', 'En curso'], ['sinempezar', 'Sin empezar'], ['hecho', 'Terminados']];
  const activo = estado.filtro || 'todos';
  const b = (attrs, text, on, clase) =>
    '<button type="button" class="' + (clase || '') + (on ? ' on' : '') + '"' + attrs + '>' + text + '</button>';
  caja.innerHTML =
    estados.map(([v, t]) => b(' data-filtro="' + v + '"', t, activo === v)).join('') +
    (tipos.length ? '<i class="sep"></i>' + tipos.map(([v, t]) =>
      b(' data-tipo="' + v + '"', t, estado.tipo === v, 'tipo')).join('') : '') +
    (materias.length ? '<i class="sep"></i>' + materias.map((t) =>
      b(' data-tag="' + esc(t) + '"', esc(t), estado.tag === t, 'tag')).join('') : '');
}

const NOMBRE_TIPO = { ruta: 'Ruta completa', destreza: 'Destreza', 'desde-cero': 'Desde cero', 'buenas-practicas': 'Buenas prácticas' };

// La lista de cursos: filas compactas, con filtro y búsqueda cuando hay muchos.
function pintarListaCursos() {
  const lista = $('#lista-cursos');
  if (!lista) return;
  const q = (estado.busqueda || '').trim().toLowerCase();
  const f = estado.filtro || 'todos';
  const pasa = (c) => {
    const pct = Number(c.pct) || 0;
    const hechas = Number(c.hechas) || 0;
    const pract = Number(c.practicas) || 0;
    if (f === 'hecho' && pct < 100) return false;
    if (f === 'sinempezar' && hechas > 0) return false;
    if (f === 'encurso' && !(hechas > 0 && pct < 100)) return false;
    if (estado.tipo && c.tipo !== estado.tipo) return false;
    if (estado.tag && !(c.materia || []).includes(estado.tag)) return false;
    if (q && !(String(c.title || '') + ' ' + String(c.description || '')).toLowerCase().includes(q)) return false;
    return pract >= 0;
  };
  const peso = (c) => { const p = Number(c.pct) || 0; return p >= 100 ? 2 : (p > 0 ? 0 : 1); };
  const orden = estado.orden || 'avance';
  const comparar = orden === 'tamano'
    ? (a, b) => (Number(b.practicas) || 0) - (Number(a.practicas) || 0)
    : orden === 'nombre'
      ? (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'es')
      : (a, b) => peso(a) - peso(b) || (Number(b.pct) || 0) - (Number(a.pct) || 0);
  const visibles = (estado.cursos || []).filter(pasa).slice().sort(comparar);
  if (!visibles.length) {
    lista.innerHTML = '<div class="pend">Ningún curso coincide con ese filtro.</div>';
    return;
  }
  lista.innerHTML = visibles.map((c) => {
    const k = encodeURIComponent(c.key);
    const pct = Math.max(0, Math.min(100, Number(c.pct) || 0));
    return '<a class="enlace cursoFila" data-curso="' + k + '" href="/trail/?board=' + k + '&view=curso">' +
      '<div class="filaTop"><b>' + esc(c.title) + '</b><em class="cursoPct">' + pct + '%</em></div>' +
      '<span>' + (c.modulos || 0) + ' módulos · ' + (c.practicas || 0) + ' prácticas · ' +
      (c.laboratorios || 0) + ' laboratorios</span>' +
      '<i class="barra"><u style="width:' + pct + '%"></u></i>' +
      '<div class="cursoTags">' +
      (c.tipo ? '<span class="tipoTag">' + esc(NOMBRE_TIPO[c.tipo] || c.tipo) + '</span>' : '') +
      (c.materia || []).map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' +
      '</a>';
  }).join('');
}

// Abre el curso aquí mismo: el dibujo lo pone /trail/curso.js, el mismo que usa Trail.
function abrirCurso(key) {
  const caja = $('#curso-detalle');
  const c = (estado.cursos || []).find((x) => x.key === key);
  if (!caja || !c) return;
  if (!window.Curso) {
    // Sin el motor compartido no se navega en silencio: se dice qué falta.
    caja.hidden = false;
    caja.textContent = 'No cargó el visor de cursos (/trail/curso.js). Recarga con Ctrl+Shift+R.';
    return;
  }
  caja.hidden = false;
  Curso.pintar(caja, c, { etiqueta: 'Curso' });
  const volver = document.createElement('button');
  volver.type = 'button';
  volver.className = 'cursoVolver';
  volver.textContent = '← Todos los cursos';
  volver.onclick = () => { caja.hidden = true; caja.innerHTML = ''; $('#lista-cursos')?.scrollIntoView({ block: 'start' }); };
  caja.prepend(volver);
  const pie = document.createElement('p');
  pie.className = 'curso-pie';
  const a = document.createElement('a');
  a.href = '/trail/?board=' + encodeURIComponent(key) + '&view=curso';
  a.textContent = 'Editar este curso en Trail';
  pie.appendChild(a);
  caja.appendChild(pie);
  caja.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- eventos de interfaz ---
document.addEventListener('click', (ev) => {
  const nav = ev.target.closest('[data-vista]');
  if (nav) {
    estado.vista = nav.dataset.vista;
    document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b === nav));
    for (const v of VISTAS) { const el = $('#' + v); if (el) el.hidden = v !== estado.vista; }
    if (estado.vista === 'enlaces') cargarCursos();
    if (estado.vista === 'ajustes') abrirSubAjustes(subAjustes);
    if (estado.vista === 'directorio') actualizarAlta();
    return;
  }
  const sub = ev.target.closest('[data-sub]');
  if (sub) { abrirSubAjustes(sub.dataset.sub); return; }
  const tipoBtn = ev.target.closest('[data-tipo]');
  if (tipoBtn) {
    estado.tipo = estado.tipo === tipoBtn.dataset.tipo ? '' : tipoBtn.dataset.tipo;
    pintarTagsCursos();
    pintarListaCursos();
    return;
  }
  const etiqueta = ev.target.closest('[data-tag]');
  if (etiqueta) {
    estado.tag = estado.tag === etiqueta.dataset.tag ? '' : etiqueta.dataset.tag;
    pintarTagsCursos();
    pintarListaCursos();
    return;
  }
  const filtro = ev.target.closest('[data-filtro]');
  if (filtro) {
    estado.filtro = filtro.dataset.filtro;
    pintarTagsCursos();
    pintarListaCursos();
    return;
  }
  const curso = ev.target.closest('[data-curso]');
  if (curso) {
    ev.preventDefault();
    abrirCurso(curso.dataset.curso);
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

$('#cursos-orden')?.addEventListener('change', (ev) => {
  estado.orden = ev.target.value;
  pintarListaCursos();
});

$('#cursos-buscar')?.addEventListener('input', (ev) => {
  estado.busqueda = ev.target.value || '';
  pintarListaCursos();
});

$('#q')?.addEventListener('input', (ev) => {
  estado.q = ev.target.value.trim();
  pintarGrid();
});

// ---------- acciones (hoja inferior) ----------
const ACCIONES = [
  { v: 'ps', t: 'Estado', d: 'proceso y memoria' },
  { v: 'logs', t: 'Registros', d: 'últimas 50 líneas' },
  { v: 'restart', t: 'Reiniciar', d: 'para y arranca' },
  { v: 'up', t: 'Iniciar', d: 'vuelve a servir' },
  { v: 'down', t: 'Detener', d: 'deja de servir', peligro: true },
  { v: 'foto', t: 'Foto', d: 'contenedor completo' },
  { v: 'backup', t: 'Copiar', d: 'copia de seguridad' },
  { v: 'copias', t: 'Copias', d: 'listar y restaurar' }
];
const PELIGRO = new Set(['restart', 'down', 'backup']);

const appPorId = (id) => (estado.datos?.apps || []).find((a) => a.id === id);
const puedeActuar = (app) => estado.agente === true && !!app && app.gestion === 'host';

async function post(verbo, datos, opciones = {}) {
  // Las lecturas del refresco van marcadas para que el registro las aparte.
  const cuerpo = opciones.auto ? { ...datos, auto: true } : datos;
  const r = await fetch('/api/tkpanel/' + verbo, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo)
  });
  const json = await r.json().catch(() => ({ ok: false, error: 'respuesta ilegible' }));
  return { codigo: r.status, json };
}

function pseudoApp(id) {
  const c = (estado.contenedores || []).find((x) => x.nombre === id);
  if (!c) return null;
  return {
    id: c.nombre, nombre: c.nombre, categoria: 'contenedor', tipo: 'contenedor',
    origen: 'docker', acceso: 'privada', gestion: 'host', contenedor: c.nombre,
    imagen: c.imagen, pseudo: true
  };
}

function abrirHoja(id) {
  const a = appPorId(id) || pseudoApp(id);
  if (!a) return;
  estado.hoja = id;
  const h = $('#hoja');
  h.hidden = false;
  $('#hoja-titulo').textContent = a.nombre;
  const permiso = puedeActuar(a);
  const detalleAgente = permiso ? 'acciones reales'
    : (a.gestion !== 'host' ? 'solo lectura' : (estado.agente === 'sin-sesion' ? 'sesión cerrada' : 'sin agente en este servidor'));
  $('#hoja-cuerpo').innerHTML = `
    <div class="sub2">${esc(a.tipo)} · ${esc(a.acceso)} · ${esc(detalleAgente)}</div>
    <div class="acc">
      ${ACCIONES.filter((x) => !(a.pseudo && (x.v === 'backup' || x.v === 'copias')))
        .map((x) => `<button data-ejecutar="${x.v}" class="${x.peligro ? 'peligro' : ''}"
        ${permiso ? '' : 'disabled'}>${x.t}<small>${x.d}</small></button>`).join('')}
    </div>
    <div id="hoja-estado"></div>`;
  if (a.gestion !== 'host') {
    $('#hoja-estado').innerHTML = `<div class="confirma">Esta app vive <b>dentro del contenedor de Hermes</b>.
      El agente del host no la puede tocar: aquí solo se lee su estado.</div>`;
  } else if (estado.agente === 'sin-sesion') {
    $('#hoja-estado').innerHTML = `<div class="confirma"><b>Tu sesión del panel está cerrada.</b>
      Vuelve a entrar para poder actuar: <a href="/">entrar al panel</a>.</div>`;
  } else if (!permiso) {
    $('#hoja-estado').innerHTML = `<div class="confirma">El agente no está instalado en este servidor.
      Estas acciones no se pueden ejecutar desde aquí.</div>`;
  }
}

function cerrarHoja() {
  $('#hoja').hidden = true;
  estado.hoja = null;
}

function pedirConfirmacion(verbo) {
  const a = appPorId(estado.hoja) || pseudoApp(estado.hoja) || { nombre: estado.hoja };
  const nombre = ACCIONES.find((x) => x.v === verbo)?.t || verbo;
  $('#hoja-estado').innerHTML = `<div class="confirma">
      <b>¿${esc(nombre)} «${esc(a.nombre)}»?</b><br>
      ${verbo === 'down' ? 'Dejará de responder hasta que lo inicies. No se guarda copia salvo que la pidas.' : ''}
      ${verbo === 'restart' ? 'Habrá unos segundos sin servicio.' : ''}
      ${verbo === 'backup' ? 'Se escribirá una copia nueva en el destino de la app.' : ''}
      <div class="fila"><button class="si" data-confirmar="${verbo}">Sí, ${esc(nombre.toLowerCase())}</button>
      ${verbo === 'down' ? `<button data-confirmar-foto="${verbo}">Con foto antes</button>` : ''}
      <button data-cancelar="1">Cancelar</button></div>
      ${verbo === 'down' ? '<small class="notaFoto">La foto guarda el contenedor entero y puede ocupar cientos de MB. Solo si piensas volver a él.</small>' : ''}
    </div>`;
}

// Antes de detener se toma una foto del contenedor. Si la foto falla, no se
// detiene: mejor negarse que dejar algo parado sin vuelta atrás.
async function fotoPrevia(id) {
  const f = await post('foto', { app: id });
  if (f.codigo >= 400 || !f.json.ok) {
    return { ok: false, motivo: f.json.error || ('HTTP ' + f.codigo) };
  }
  return { ok: true, id: f.json.id, bytes: f.json.bytes || 0, piezas: (f.json.piezas || []).length };
}

async function ejecutar(verbo, conFoto = false) {
  const id = estado.hoja;
  const nombre = ACCIONES.find((x) => x.v === verbo)?.t || verbo;
  $('#hoja-estado').innerHTML = `<div class="res">Ejecutando ${esc(nombre.toLowerCase())}…</div>`;
  try {
    let nota = '';
    // La foto NO se toma sola: solo cuando se pide expresamente, porque ocupa
    // el sistema de ficheros completo del contenedor.
    if (conFoto) {
      $('#hoja-estado').innerHTML = '<div class="res">Tomando foto…</div>';
      const f = await fotoPrevia(id);
      if (!f.ok) {
        $('#hoja-estado').innerHTML = `<div class="res err">No se ha hecho nada: la foto falló (${esc(f.motivo)}).</div>`;
        return;
      }
      nota = `foto ${f.id} · ${pesa(f.bytes)} · ${f.piezas} piezas\n`;
      $('#hoja-estado').innerHTML = '<div class="res">Foto guardada. Ejecutando…</div>';
    }
    const { codigo, json } = await post(verbo, { app: id, lines: verbo === 'logs' ? 50 : undefined });
    if (verbo === 'copias' && codigo < 400) {
      pintarCopias(id, json.copias || [], json.programacion);
      refrescarAcciones();
      return;
    }
    const cuerpo = verbo === 'logs' && Array.isArray(json.lines)
      ? json.lines.join('\n')
      : Object.entries(json).filter(([k]) => k !== 'ok').map(([k, v]) => k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : v)).join('\n');
    const clase = codigo < 400 && json.ok ? 'ok' : 'err';
    $('#hoja-estado').innerHTML = `<div class="res ${clase}">HTTP ${codigo}${json.simulado ? ' · simulado' : ''}\n${esc(nota + cuerpo)}</div>`;
  } catch {
    $('#hoja-estado').innerHTML = `<div class="res err">No se pudo hablar con el agente.</div>`;
  }
  refrescarAcciones();
}

function pesa(n) {
  if (!Number.isFinite(n)) return '—';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return v.toFixed(v < 10 && i > 0 ? 1 : 0) + ' ' + u[i];
}

function pintarCopias(idApp, lista, prog) {
  const cuando = prog && prog.configurada ? 'Copia ' + esc(prog.texto) : 'Sin copia programada';
  if (!lista.length) {
    $('#hoja-estado').innerHTML = `<div class="sub2">${cuando}</div>
      <div class="pend">Todavía no hay copias de esta app.</div>`;
    return;
  }
  $('#hoja-estado').innerHTML = `
    <div class="sub2">${cuando} · ${lista.length} copia${lista.length === 1 ? '' : 's'} guardada${lista.length === 1 ? '' : 's'}</div>
    ${lista.map((c) => `<div class="act2">
      <div><b>${esc(c.id)}</b>
        <div class="r">${esc(c.creada ? new Date(c.creada).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')}
        · ${pesa(c.bytes)} · ${c.ficheros ?? '—'} ficheros</div></div>
      <button data-restaurar="${esc(c.id)}" data-app="${esc(idApp)}" class="peligro">Restaurar</button>
    </div>`).join('')}`;
}

function confirmarRestaurar(idApp, idCopia) {
  $('#hoja-estado').innerHTML = `<div class="confirma">
      <b>¿Restaurar ${esc(idCopia)} sobre «${esc(appPorId(idApp)?.nombre || idApp)}»?</b><br>
      El contenido actual no se borra: queda al lado con el sufijo <code>.antes-de-${esc(idCopia)}</code>.
      La app tiene que estar detenida; si sigue corriendo, el agente se niega.<br>
      <div class="fila"><button class="si" data-confirmar-restaurar="${esc(idCopia)}" data-app="${esc(idApp)}">Sí, restaurar</button>
      <button data-cancelar="1">Cancelar</button></div>
    </div>`;
}

async function ejecutarRestaurar(idApp, idCopia) {
  $('#hoja-estado').innerHTML = '<div class="res">Restaurando…</div>';
  try {
    const { codigo, json } = await post('restore', { app: idApp, backup_id: idCopia });
    const cuerpo = Object.entries(json).filter(([k]) => k !== 'ok')
      .map(([k, v]) => k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : v)).join('\n');
    $('#hoja-estado').innerHTML = `<div class="res ${codigo < 400 && json.ok ? 'ok' : 'err'}">HTTP ${codigo}\n${esc(cuerpo)}</div>`;
  } catch {
    $('#hoja-estado').innerHTML = '<div class="res err">No se pudo hablar con el agente.</div>';
  }
  refrescarAcciones();
}

// Salud de las copias sin pedir nada nuevo al agente: el verbo `copias` da la
// última copia de cada app y la auditoría dice si el temporizador falló.
// La salud de las copias deducida de la auditoría: cero llamadas al agente.
// Antes se pedía `copias` por cada app en cada refresco — dos llamadas por
// minuto que ensuciaban el registro sin que el usuario tocara nada.
async function cargarSaludCopias(filas) {
  const apps = (estado.datos?.apps || []).filter((a) => a.gestion === 'host');
  if (!apps.length) { estado.salud = { apps: [] }; return; }
  const salida = apps.map((a) => {
    const copias = (filas || []).filter((f) => f.verbo === 'backup' && f.app === a.id);
    const ok = copias.filter((f) => f.resultado === 'ok')[0] || null;
    const fallo = copias.find((f) => f.resultado === 'error') || null;
    const id = ok && /bk-[0-9]{8}-[0-9]{6}/.exec(ok.detalle || '');
    return {
      id: a.id, rutas: 1,
      ultima: id ? { id: id[0], creada: new Date(ok.ts).toISOString(), bytes: null } : null,
      fallo: fallo ? { ts: fallo.ts, detalle: fallo.detalle } : null
    };
  });
  estado.salud = { apps: salida };
  if (estado.datos) pintarTodo();
}

// ---------- Contenedores ----------
async function cargarContenedores(auto = false) {
  try {
    const { codigo, json } = await post('contenedores', {}, { auto });
    if (codigo >= 400) { estado.contenedores = null; pintarContenedores(); return; }
    estado.contenedores = json.contenedores || [];
  } catch {
    estado.contenedores = null;
  }
  pintarContenedores();
}

// Compara con la última lista vista: si un contenedor desaparece, se avisa.
// No puede pasar por el panel (el agente no tiene verbo de borrado);
// si pasa, es señal de que alguien lo hizo por consola.
const CLAVE_VISTOS = 'tkpanel.contenedores.vistos';

function avisarDesaparecidos(lista) {
  const caja = $('#aviso-desaparecidos');
  if (!caja) return;
  let previos = {};
  try { previos = JSON.parse(localStorage.getItem(CLAVE_VISTOS) || '{}'); } catch { previos = {}; }
  const ahora = {};
  for (const c of lista) ahora[c.nombre] = previos[c.nombre] || new Date().toISOString();
  const faltan = Object.keys(previos).filter((n) => !(n in ahora));
  if (faltan.length) {
    const cuando = previos[faltan[0]] ? new Date(previos[faltan[0]]) : null;
    const hora = cuando ? cuando.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
    caja.hidden = false;
    caja.innerHTML = `<strong>FALTAN ${faltan.length} CONTENEDOR${faltan.length > 1 ? 'ES' : ''}</strong>
      <span>${faltan.map(esc).join(', ')}${hora ? ' · vistos por última vez a las ' + hora : ''}</span>
      <small>El panel no puede borrar contenedores: alguien lo ha hecho por consola.</small>`;
  } else {
    caja.hidden = true;
    caja.innerHTML = '';
  }
  try { localStorage.setItem(CLAVE_VISTOS, JSON.stringify(ahora)); } catch {}
}

function pintarContenedores() {
  const caja = $('#lista-contenedores');
  const sect = $('#sect-contenedores');
  if (!caja || !sect) return;
  const lista = estado.contenedores;
  if (!lista || !lista.length) {
    sect.hidden = true;
    caja.innerHTML = '';
    return;
  }
  sect.hidden = false;
  $('#n-cont').textContent = lista.length;
  avisarDesaparecidos(lista);
  caja.innerHTML = lista.map((c) => {
    const estadoCls = c.estado === 'running' ? 'arriba' : 'sin';
    const k = c.clasificacion || null;
    const etiquetas = [
      c.declarada ? '<span class="ct-nota">es tarjeta</span>' : '',
      c.protegido ? '<span class="ct-nota">protegido</span>' : '',
      k ? `<span class="ct-nota ${k.datos === 'fuera' ? 'ok' : 'aviso'}" title="${esc(k.motivoDatos || '')}">${
        k.datos === 'fuera' ? 'datos fuera' : k.datos === 'memoria' ? 'en memoria' : 'datos dentro'}</span>` : '',
      k && k.laboratorio ? '<span class="ct-nota ok">laboratorio</span>' : '',
      k && k.red && k.red.expuestos.length ? '<span class="ct-nota mal">público</span>' : '',
      k && k.privilegiado ? '<span class="ct-nota mal">privilegiado</span>' : '',
      k && k.socket ? '<span class="ct-nota mal">socket</span>' : '',
      k && (!k.limites.memoria || !k.limites.procesos) ? '<span class="ct-nota aviso">sin límites</span>' : ''
    ].join('');
    return `<article class="app${c.protegido ? ' protegida' : ''}">
      <div class="hd">
        <div class="ico">${esc(c.nombre.slice(0, 1).toUpperCase())}</div>
        <div><div class="nm">${esc(c.nombre)}</div><div class="biz ct-img">${esc(c.imagen)}</div></div>
        <div class="st ${estadoCls}">● ${esc(c.detalle.replace(/^Up /, '') || c.estado)}</div>
      </div>
      <div class="meta">
        ${c.puertos.length ? `<span>${c.puertos[0]}</span><span>·</span>` : ''}
        <span>contenedor</span>${etiquetas}
      </div>
      <div class="acts">
        ${c.protegido
          ? '<span class="btn">Protegido</span>'
          : `<button class="btn" data-accion="${esc(c.nombre)}">Acción</button>`}
        <button class="btn" data-det="${esc(c.nombre)}" ${c.protegido ? 'data-solo-estado="1"' : ''}>Detalle</button>
      </div>
    </article>`;
  }).join('');
}

async function refrescarAcciones() {
  // Con la pestaña en segundo plano no se sondea: era la fuente de las
  // «acciones» que aparecían sin que su dueño estuviera delante.
  if (document.hidden && estado.agente === true) return;
  try {
    const r = await fetch('/api/tkpanel/auditoria', { cache: 'no-store', credentials: 'same-origin' });
    if (r.status === 401) { estado.agente = 'sin-sesion'; sesionCerrada(); return; }
    if (!r.ok) throw new Error('sin agente');
    const { filas } = await r.json();
    estado.agente = true;
    await cargarSaludCopias(filas);
    cargarContenedores(true);
    $('#estado-agente').textContent = 'conectado';
    $('#acciones').innerHTML = filas.length ? filas.slice(0, 6).map((f) => `<div class="act2">
        <time>${esc(new Date(f.ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))}</time>
        <div><b>${esc(f.verbo || '—')}</b> ${esc(f.app || '')}
          <div class="${f.resultado === 'ok' ? 'r' : 'r no'}">${esc(f.resultado)}${f.detalle ? ' · ' + esc(f.detalle) : ''}</div></div>
        <span class="ml">${esc((f.origen || '').replace('::ffff:', ''))}</span></div>`).join('')
      : '<div class="pend">Sin acciones todavía.</div>';
  } catch {
    estado.agente = false;
    $('#estado-agente').textContent = 'sin agente';
    $('#acciones').innerHTML = '<div class="pend">El agente no está conectado en este servidor. Las tarjetas siguen funcionando en solo lectura.</div>';
  }
}

document.addEventListener('click', (ev) => {
  const acc = ev.target.closest('[data-accion]');
  if (acc) { abrirHoja(acc.dataset.accion); return; }
  if (ev.target.closest('#hoja-cerrar')) { cerrarHoja(); return; }
  if (ev.target.id === 'hoja') { cerrarHoja(); return; }
  const ejec = ev.target.closest('[data-ejecutar]');
  if (ejec) {
    const v = ejec.dataset.ejecutar;
    if (PELIGRO.has(v)) pedirConfirmacion(v); else ejecutar(v);
    return;
  }
  const conf = ev.target.closest('[data-confirmar]');
  if (conf) { ejecutar(conf.dataset.confirmar, false); return; }
  const confFoto = ev.target.closest('[data-confirmar-foto]');
  if (confFoto) { ejecutar(confFoto.dataset.confirmarFoto, true); return; }
  const rest = ev.target.closest('[data-restaurar]');
  if (rest) { confirmarRestaurar(rest.dataset.app, rest.dataset.restaurar); return; }
  const restC = ev.target.closest('[data-confirmar-restaurar]');
  if (restC) { ejecutarRestaurar(restC.dataset.app, restC.dataset.confirmarRestaurar); return; }
  if (ev.target.closest('[data-cancelar]')) { $('#hoja-estado').innerHTML = ''; return; }
});

document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrarHoja(); });


// ---------- Directorio: alta de apps ----------
// El formulario pide lo mínimo (nombre y tipo) y deduce el resto: identificador,
// puerto libre, contenedor y ruta. El comando generado crea la carpeta y el
// esqueleto, además de registrar la app.
const SLUG = /^[a-z0-9][a-z0-9-]{0,19}$/;
const sinComillas = (s) => String(s).replace(/'/g, '').trim();

// Rutas del despliegue: se leen de rutas.json (junto a la página) para que el
// repositorio no lleve rutas de ningún servidor concreto.
const RUTAS = { agente: '/etc/tkpanel/agent.json', catalogo: 'catalogo.json', datos: '/srv' };

let altaTipo = 'estatico';
const altaEdit = { id: false, puerto: false, ruta: false };

function slugDe(nombre) {
  return sinComillas(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || '';
}

function appsActuales() { return (estado.datos && estado.datos.apps) || []; }

function puertoLibre() {
  const usados = new Set(appsActuales().map((a) => Number(a.puerto)).filter(Boolean));
  usados.add(8793);
  let p = 8800;
  while (usados.has(p) && p < 8850) p += 1;
  return p;
}

function contenedoresListos() {
  return (estado.contenedores || []).filter((c) => !c.protegido).map((c) => c.nombre);
}

function valoresAlta() {
  const id = sinComillas($('#alta-id').value || '') || slugDe($('#alta-nombre').value || '');
  const puerto = Number($('#alta-puerto').value) || 0;
  const ruta = sinComillas($('#alta-ruta').value || '');
  return {
    id,
    nombre: sinComillas($('#alta-nombre').value || '') || $('#alta-id').value || '',
    categoria: $('#alta-categoria').value || 'negocio',
    tipo: altaTipo,
    puerto, ruta,
    acceso: $('#alta-acceso').value || 'privada',
    contenedor: altaTipo === 'contenedor' ? ($('#alta-contenedor').value || '') : (altaTipo === 'servicio' ? id : 'apps-hub')
  };
}

// Rellena los campos deducidos y el resumen de lo que se creará.
function actualizarAlta() {
  const nombre = sinComillas($('#alta-nombre').value || '');
  const id = altaEdit.id ? sinComillas($('#alta-id').value || '') : (slugDe(nombre) || sinComillas($('#alta-id').value || ''));
  if (!altaEdit.id) $('#alta-id').value = id;

  // categoría: lista de las que ya existen
  const grupo = $('#alta-categoria');
  if (grupo && !grupo.options.length) {
    const usados = [...new Set(appsActuales().map((a) => a.categoria || a.negocio).filter(Boolean))];
    const base = ['negocio', 'personal'];
    const lista = [...base, ...usados.filter((x) => !base.includes(x) && x !== 'otro'), 'otro'];
    grupo.innerHTML = lista.map((n) => `<option value="${esc(n)}">${esc(CATEGORIAS[n] || n)}</option>`).join('');
  }

  // campo de contenedor solo para el tipo «contenedor»
  const campoC = $('#alta-cont-campo');
  const selC = $('#alta-contenedor');
  campoC.hidden = altaTipo !== 'contenedor';
  if (altaTipo === 'contenedor' && selC && !selC.options.length) {
    const names = contenedoresListos();
    selC.innerHTML = names.length
      ? names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')
      : '<option value="">— no hay contenedores —</option>';
  }

  // valores deducidos (salvo que se hayan editado a mano en «Avanzado»)
  if (altaTipo === 'estatico') {
    if (!altaEdit.puerto) $('#alta-puerto').value = 8793;
    if (!altaEdit.ruta) $('#alta-ruta').value = id ? `${RUTAS.datos}/apps-hub/${id}` : '';
  } else if (altaTipo === 'servicio') {
    if (!altaEdit.puerto) $('#alta-puerto').value = puertoLibre();
    if (!altaEdit.ruta) $('#alta-ruta').value = id ? `${RUTAS.datos}/${id}` : '';
  } else {
    const c = (estado.contenedores || []).find((x) => x.nombre === selC.value);
    if (!altaEdit.puerto) $('#alta-puerto').value = c && c.puertos && c.puertos.length ? c.puertos[0] : '';
    if (!altaEdit.ruta) $('#alta-ruta').value = '';
  }

  const d = valoresAlta();
  const r = $('#alta-resumen');
  if (!id) { r.textContent = 'Escribe un nombre para ver qué se va a crear.'; return; }
  const partes = [`identificador <b>${esc(id)}</b>`];
  if (d.tipo === 'estatico') {
    partes.push('carpeta <b>' + esc(d.ruta) + '</b> con un index.html de partida');
    partes.push('se verá en <b>http://127.0.0.1:8793/' + esc(id) + '/</b> (comparte el puerto de apps-hub)');
  } else if (d.tipo === 'servicio') {
    partes.push('carpeta <b>' + esc(d.ruta) + '</b>');
    partes.push('puerto <b>' + d.puerto + '</b>' + (d.puerto ? '' : ' (sin puerto libre)'));
    partes.push('contenedor <b>' + esc(id) + '</b>');
  } else {
    partes.push('contenedor <b>' + esc(d.contenedor || '—') + '</b>' + (d.puerto ? ' · puerto ' + d.puerto : ''));
  }
  r.innerHTML = 'Se creará: ' + partes.join(' · ');
}

async function cargarRutas() {
  try {
    const r = await fetch('rutas.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j.agente) RUTAS.agente = j.agente;
    if (j.catalogo) RUTAS.catalogo = j.catalogo;
    if (j.datos) RUTAS.datos = j.datos;
  } catch {}
}

function comandoAlta(d) {
  const probe = d.tipo === 'estatico'
    ? `http://127.0.0.1:8793/${d.id}/`
    : `http://127.0.0.1:${d.puerto}/`;
  const dir = d.ruta || '';
  const archivo = d.tipo === 'estatico' ? `${dir}/index.html` : '';
  const esqueleto = `<!doctype html><meta charset=utf-8><title>${d.nombre}</title><h1>${d.nombre}</h1>`;

  const e = d.tipo === 'estatico'
    ? `{'id':'${d.id}','nombre':'${d.nombre}','desc':'','categoria':'${d.categoria}','tipo':'estatico','origen':'archivo','probe':'${probe}','abrir':'','puerto':8793,'acceso':'${d.acceso}','ruta':'${archivo}','gestion':'contenedor'}`
    : `{'id':'${d.id}','nombre':'${d.nombre}','desc':'','categoria':'${d.categoria}','tipo':'${d.tipo}','origen':'${d.tipo === 'contenedor' ? 'docker' : 'proceso'}','probe':'${probe}','abrir':'','puerto':${d.puerto || 0},'acceso':'${d.acceso}','gestion':'host'${dir ? `,'ruta':'${dir}'` : ''}}`;

  const n = d.tipo === 'estatico' ? ''
    : `{'id':'${d.id}','contenedor':'${d.contenedor}','probe':'${probe}'${dir ? `,'rutas':['${dir}']` : ''}}`;

  // La comprobación de puerto ocupado solo aplica a «servicio»: en estática el
  // 8793 es de apps-hub y por definición está escuchando.
  const check = d.tipo === 'servicio' && d.puerto
    ? [`s=socket.socket();s.settimeout(0.4);ocupado=s.connect_ex(('127.0.0.1',${d.puerto}))==0;s.close()`,
       "assert not ocupado,'el puerto está ocupado: cámbialo en Avanzado'"]
    : [];

  const py = [
    'import json,shutil,os,socket',
    `A='${RUTAS.agente}';C='${RUTAS.catalogo}'`,
    "shutil.copy(A,A+'.bak');shutil.copy(C,C+'.bak')",
    ...check,
    dir ? `os.makedirs('${dir}',exist_ok=True)` : '',
    archivo ? `os.path.exists('${archivo}') or open('${archivo}','x').write('${esqueleto}')` : '',
    'a=json.load(open(A));c=json.load(open(C))',
    `e=${e}`,
    "c['apps']=[x for x in c['apps'] if x['id']!=e['id']]+[e]",
    n ? `n=${n};a['apps']=[x for x in a['apps'] if x['id']!=n['id']]+[n]` : '',
    "json.dump(c,open(C,'w'),indent=2,ensure_ascii=False)",
    "json.dump(a,open(A,'w'),indent=2)",
    `print('alta:',e['id'],'· catalogo',len(c['apps']),'apps · agente',len(a['apps']),'apps')`
  ].filter(Boolean).join(';');

  const despues = d.tipo === 'estatico' ? '' : ' && sudo systemctl restart tkpanel-agent && sudo systemctl is-active tkpanel-agent';
  return `sudo python3 -c "${py}"${despues}`;
}

function altaErrores(d) {
  const errores = [];
  if (!SLUG.test(d.id)) errores.push('el identificador debe ser minúsculas, números o guiones (máx. 20). Escribe un nombre válido.');
  if (!d.nombre) errores.push('falta el nombre');
  if (appsActuales().some((a) => a.id === d.id)) errores.push(`ya existe una aplicación con el identificador «${d.id}»`);
  if (d.tipo !== 'estatico' && (!Number.isInteger(d.puerto) || d.puerto < 1 || d.puerto > 65535)) {
    errores.push('sin puerto: no hay ninguno libre en el rango, indícalo en Avanzado');
  }
  if (d.tipo === 'contenedor' && !d.contenedor) errores.push('elige el contenedor al que corresponde');
  if (d.tipo !== 'contenedor' && !d.ruta) errores.push('falta la ruta de datos');
  return errores;
}

function generarAlta() {
  const d = valoresAlta();
  const salida = $('#alta-salida');
  const errores = altaErrores(d);
  if (errores.length) {
    salida.hidden = false;
    $('#alta-comando').textContent = '—';
    $('#alta-nota').innerHTML = '<b>No se puede generar:</b><br>' + errores.map((e) => '· ' + esc(e)).join('<br>');
    return;
  }
  salida.hidden = false;
  $('#alta-comando').textContent = comandoAlta(d);
  const notas = [];
  if (d.tipo === 'estatico') {
    notas.push(`carpeta ${d.ruta} con un index.html de partida`);
    notas.push('se verá en 8793/' + d.id + '/' + ' (apps-hub)');
  } else if (d.tipo === 'servicio') {
    notas.push(`puerto ${d.puerto}`);
    notas.push(`carpeta ${d.ruta}`);
    notas.push(`contenedor «${d.id}»`);
  } else {
    notas.push(`contenedor «${d.contenedor}»`);
  }
  notas.push('se respaldan catálogo y agente con sufijo .bak antes de escribir');
  $('#alta-nota').innerHTML = 'Comprobado aquí: ' + esc(notas.join(' · ')) + '.';
}

document.addEventListener('input', (ev) => {
  if (!ev.target.closest('#f-alta')) return;
  if (ev.target.id === 'alta-id') altaEdit.id = true;
  if (ev.target.id === 'alta-puerto') altaEdit.puerto = true;
  if (ev.target.id === 'alta-ruta') altaEdit.ruta = true;
  actualizarAlta();
});

document.addEventListener('click', (ev) => {
  const tp = ev.target.closest('[data-tipo-app]');
  if (!tp) return;
  altaTipo = tp.dataset.tipoApp;
  document.querySelectorAll('#alta-tipos .tipo').forEach((b) => b.classList.toggle('on', b === tp));
  altaEdit.puerto = false;
  altaEdit.ruta = false;
  $('#alta-puerto').value = '';
  $('#alta-ruta').value = '';
  actualizarAlta();
});

document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-alta]')) { generarAlta(); return; }
  if (ev.target.id !== 'alta-copiar') return;
  const texto = $('#alta-comando').textContent || '';
  if (!texto || texto === '—') return;
  navigator.clipboard?.writeText(texto).then(
    () => { ev.target.textContent = 'Copiado'; setTimeout(() => { ev.target.textContent = 'Copiar comando'; }, 1500); },
    () => { window.prompt('Copia el comando:', texto); }
  );
});

cargarVersiones();
cargarRutas();
cargar();
refrescarAcciones();
setInterval(cargar, 15000);
setInterval(refrescarAcciones, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescarAcciones(); });
// ---------- Copias, Acceso y Ajustes ----------
function pintarCopias() {
  const caja = $('#caja-copias');
  if (!caja) return;
  const r = estado.registro;
  if (!r) { caja.innerHTML = '<div class="pend">Leyendo las copias…</div>'; return; }
  const copias = (r.acciones || []).filter((a) => a.verbo === 'backup');
  if (!copias.length) {
    caja.innerHTML = '<div class="pend">Sin copias en los últimos 7 días. La copia diaria corre a las 04:05 y se activa con el módulo de copias.</div>';
    return;
  }
  caja.innerHTML = `<h3>Últimas copias <span>${copias.length} en 7 días</span></h3>
    <div class="reg-lista">${copias.slice(0, 40).map((c) => {
      const mal = c.resultado !== 'ok';
      return `<div class="reg-fila ${mal ? 'mal' : ''}"><time>${esc(HORA(c.ts))}</time>
        <div><b>${esc(c.app || '—')}</b> <span class="det">${esc(c.detalle || (mal ? 'error' : 'hecha'))}</span></div>
        <span class="origen">${esc(c.origen === 'temporizador' ? 'temporizador' : origenLegible(c.origen))}</span></div>`;
    }).join('')}</div>`;
}

function pintarAcceso() {
  const caja = $('#acceso-datos');
  if (!caja) return;
  const d = estado.datos;
  const host = location.host || '';
  caja.innerHTML = `<h3>Este panel</h3>
    <div class="fila"><div><div class="nom">Dirección</div><div class="sub">la que responde ahora mismo</div></div><div class="fin">${esc(host)}</div></div>
    <div class="fila"><div><div class="nom">Servidor</div><div class="sub">${esc(d?.servidor?.nombre || '—')}</div></div><div class="fin">${esc(d?.servidor?.ip || '—')}</div></div>
    <div class="fila"><div><div class="nom">Certificado</div><div class="sub">lo pone el túnel; no hace falta comprar dominio</div></div><div class="fin">automático</div></div>
    <div class="fila"><div><div class="nom">Puertos públicos</div><div class="sub">el panel no abre ninguno: se llega por el túnel</div></div><div class="fin">—</div></div>`;
}

function pintarAjustes() {
  const caja = $('#ajustes-caja');
  if (!caja) return;
  const r = estado.registro;
  caja.innerHTML = `<h3>Panel y agente</h3>
    <div class="fila"><div><div class="nom">Versión del panel</div><div class="sub">interfaz</div></div><div class="fin">${esc(PANEL_VERSION)}</div></div>
    <div class="fila"><div><div class="nom">Agente del host</div><div class="sub">verbos cerrados, firmado</div></div><div class="fin">${estado.vAgente ? 'v' + esc(estado.vAgente) : '—'}</div></div>
    <div class="fila"><div><div class="nom">Sondeo</div><div class="sub">solo para el estado de las tarjetas</div></div><div class="fin">${r && r.sondeoMs ? Math.round(r.sondeoMs / 1000) + ' s' : '60 s'}</div></div>
    <div class="fila"><div><div class="nom">Retención del registro</div><div class="sub">acciones y sucesos</div></div><div class="fin">7 días</div></div>
    <div class="fila"><div><div class="nom">Herramientas del sistema</div><div class="sub">/etc, systemd y cortafuegos</div></div><div class="fin">fuera del panel</div></div>`;
}

// ---------- Guía de la interfaz ----------
// Recorrido breve por las zonas del panel. Se abre con «¿Cómo va esto?».
const GUIA = [
  { vista: 'resumen', sel: '#kpis', t: 'Resumen',
    d: 'Al entrar ves el estado general del servidor: cuántas aplicaciones declaradas responden y, debajo, los recursos medidos en el host: CPU, memoria, disco y tiempo encendido. Las barras pasan a ámbar por encima del 70 % y a rojo por encima del 80 %.' },
  { vista: 'resumen', sel: '#avisos', t: 'Avisos',
    d: 'Cuando una aplicación deja de responder o una copia falla, aparece aquí con su motivo y su hora. Si no hay nada pendiente, la zona queda vacía a propósito.' },
  { vista: 'aplicaciones', sel: '#filtros', t: 'Aplicaciones',
    d: 'Cada tarjeta corresponde a una aplicación declarada en el catálogo: su categoría, su puerto y la latencia real de la última comprobación. «Abrir» lleva a la aplicación; «Detalle» muestra su historial; «Acción» permite operarla si el agente del host la conoce. Desde aquí se da de alta una aplicación nueva.' },
  { vista: 'contenedores', sel: '#lista-contenedores', t: 'Contenedores',
    d: 'La lista real de contenedores del host, con su clasificación: dónde vive el estado, si publica en todas las interfaces, si tiene límites de recursos y si cumple la política de laboratorio. Los contenedores protegidos se muestran sin acciones.' },
  { vista: 'enlaces', sel: '#enlaces', t: 'Enlaces',
    d: 'Los accesos que se abren a diario: los cursos y los tableros propios, en un solo sitio. Es personalización: un panel recién instalado no trae esta vista.' },
  { vista: 'ajustes', sub: 'copias', sel: '#caja-copias', t: 'Ajustes · Copias',
    d: 'La copia diaria de las rutas declaradas, a las 04:05 y con retención de siete días. La foto completa de un contenedor es otra cosa: se guarda solo cuando se pide, porque puede ocupar varios gigabytes.' },
  { vista: 'ajustes', sub: 'registro', sel: '#caja-registro-lista', t: 'Ajustes · Registro',
    d: 'Dos listas: Acciones reúne lo que se pidió desde el panel y Sucesos lo que ocurrió por sí solo —una caída con su causa, una vuelta con su duración—. Se conservan siete días. El sondeo no se escribe aquí: solo actualiza el estado.' },
  { vista: 'ajustes', sub: 'acceso', sel: '#acceso-datos', t: 'Ajustes · Acceso',
    d: 'Cómo se llega al panel sin dominio ni puertos abiertos: la dirección del túnel, el servidor y el certificado. Tailscale es un proveedor; la vista admite Cloudflare Tunnel, WireGuard, ZeroTier, frp o un túnel SSH inverso.' },
  { vista: 'ajustes', sub: 'panel', sel: '#ajustes-caja', t: 'Ajustes · Panel',
    d: 'Versión del panel, versión del agente, frecuencia de sondeo y retención del registro. El sistema, systemd y el cortafuegos no se tocan desde aquí: eso se hace con un comando, no con un botón.' },
  { vista: 'acerca', sel: '#acerca', t: 'Acerca de TKPanel',
    d: 'Cómo está montado: el panel firma cada orden y el agente del host, con verbos cerrados, la ejecuta sobre Docker a través de un proxy con lista blanca. Aquí están también los límites de esta versión.' }
];

let guiaPaso = -1;
let guiaCaja = null;

function guiaCerrar() {
  guiaPaso = -1;
  if (guiaCaja) guiaCaja.remove();
  guiaCaja = null;
  document.querySelectorAll('.guia-foco').forEach((el) => el.classList.remove('guia-foco'));
}

function guiaIr(n) {
  if (n < 0 || n >= GUIA.length) { guiaCerrar(); return; }
  guiaPaso = n;
  const p = GUIA[n];
  const tab = document.querySelector(`[data-vista="${p.vista}"]`);
  if (tab && !tab.classList.contains('on')) tab.click();
  if (p.sub) abrirSubAjustes(p.sub);
  if (!guiaCaja) {
    guiaCaja = document.createElement('div');
    guiaCaja.className = 'guia-caja';
    guiaCaja.innerHTML = `<div class="g-cab"><span id="guia-n"></span><button id="guia-x" aria-label="Cerrar">✕</button></div>
      <b id="guia-t"></b><p id="guia-d"></p>
      <div class="g-botones"><button id="guia-ant">← Anterior</button><button id="guia-sig" class="pri">Siguiente →</button></div>`;
    document.body.appendChild(guiaCaja);
    guiaCaja.querySelector('#guia-x').onclick = guiaCerrar;
    guiaCaja.querySelector('#guia-ant').onclick = () => guiaIr(guiaPaso - 1);
    guiaCaja.querySelector('#guia-sig').onclick = () => guiaIr(guiaPaso + 1);
  }
  guiaCaja.querySelector('#guia-n').textContent = `Paso ${n + 1} de ${GUIA.length}`;
  guiaCaja.querySelector('#guia-t').textContent = p.t;
  guiaCaja.querySelector('#guia-d').textContent = p.d;
  guiaCaja.querySelector('#guia-ant').disabled = n === 0;
  guiaCaja.querySelector('#guia-sig').textContent = n === GUIA.length - 1 ? 'Terminar' : 'Siguiente →';
  document.querySelectorAll('.guia-foco').forEach((el) => el.classList.remove('guia-foco'));
  setTimeout(() => {
    const el = document.querySelector(p.sel);
    if (el) { el.classList.add('guia-foco'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }, 60);
}

document.addEventListener('click', (ev) => {
  if (ev.target.closest('#guia')) guiaIr(0);
});
