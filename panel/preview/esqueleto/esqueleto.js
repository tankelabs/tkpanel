// Vista previa del esqueleto: tres estados sobre los mismos datos de ejemplo.
const VISTAS = [
  ['resumen', 'Resumen'], ['contenedores', 'Contenedores'], ['aplicaciones', 'Aplicaciones'],
  ['copias', 'Copias'], ['registro', 'Registro'], ['acceso', 'Acceso'], ['ajustes', 'Ajustes']
];

const CONTENEDORES = {
  pelado: [
    { n: 'hermes-agent', img: 'nousresearch/hermes-agent', est: 'running', det: 'Up 3 minutos', tags: ['protegido'], prot: true },
    { n: 'tkpanel-dockerproxy', img: 'tecnativa/docker-socket-proxy', est: 'running', det: 'Up 3 minutos', tags: ['protegido'], prot: true }
  ],
  modulos: [
    { n: 'hermes-agent', img: 'nousresearch/hermes-agent', est: 'running', det: 'Up 2 días', tags: ['protegido'], prot: true },
    { n: 'tkpanel-dockerproxy', img: 'tecnativa/docker-socket-proxy', est: 'running', det: 'Up 2 días', tags: ['protegido'], prot: true },
    { n: 'apps-hub', img: 'nginx:1.27-alpine', est: 'running', det: 'Up 2 días · healthy', tags: ['datos fuera', 'laboratorio'], ok: true },
    { n: 'trail', img: 'nginx:1.27-alpine', est: 'running', det: 'Up 2 días · healthy', tags: ['datos fuera'], ok: true },
    { n: 'trail-mcp', img: 'node:22-alpine', est: 'running', det: 'Up 2 días', tags: ['datos fuera'], ok: true }
  ],
  mio: [
    { n: 'apps-hub', img: 'nginx:1.27-alpine', est: 'running', det: 'Up 11 horas · healthy', tags: ['es tarjeta', 'datos fuera'], ok: true },
    { n: 'bot-demo', img: 'bot-demo', est: 'exited', det: 'Exited (0) 2 semanas', tags: ['datos dentro'], mal: true },
    { n: 'hermes-agent', img: 'nousresearch/hermes-agent', est: 'running', det: 'Up 25 horas', tags: ['protegido'], prot: true },
    { n: 'lab-dvwa', img: 'vulnerables/web-dvwa', est: 'running', det: 'Up 12 horas', tags: ['datos dentro', 'laboratorio'], aviso: true },
    { n: 'lab-juiceshop', img: 'bkimminich/juice-shop', est: 'running', det: 'Up 12 horas', tags: ['en memoria'], aviso: true },
    { n: 'tienda', img: 'tienda:latest', est: 'running', det: 'Up 8 días · healthy', tags: ['datos fuera'], ok: true },
    { n: 'tkpanel-dockerproxy', img: 'tecnativa/docker-socket-proxy', est: 'running', det: 'Up 18 horas', tags: ['protegido'], prot: true },
    { n: 'trail', img: 'nginx:1.27-alpine', est: 'running', det: 'Up 44 horas · healthy', tags: ['datos fuera'], ok: true },
    { n: 'trail-mcp', img: 'node:22-alpine', est: 'running', det: 'Up 4 días', tags: ['datos fuera'], ok: true }
  ]
};

const APPS = {
  pelado: [],
  modulos: [
    { n: 'Apps hub', b: 'contenido', p: '8793', ms: 4 },
    { n: 'Trail', b: 'proyectos', p: '8642', ms: 6 }
  ],
  mio: [
    { n: 'Apps hub', b: 'contenido', p: '8793', ms: 4 },
    { n: 'Trail', b: 'proyectos', p: '8642', ms: 6 },
    { n: 'Tienda', b: 'hotspot', p: '5000', ms: 12 },
    { n: 'Catalogo', b: 'producto', p: '8899', ms: 7 }
  ]
};

const SUGERENCIAS = {
  pelado: [
    { t: 'Túnel de acceso', d: 'Para entrar sin abrir puertos ni contratar dominio', c: 'instalar tailscale' },
    { t: 'Copias diarias', d: 'Una copia al día de lo que declaren tus apps', c: 'systemctl enable tkpanel-copia.timer' },
    { t: 'Catálogo de apps', d: 'Para servir tus propias páginas en un contenedor' , c: 'instalar apps-hub' }
  ],
  modulos: [
    { t: 'Copias diarias', d: 'Ya hay apps con rutas que copiar', c: 'systemctl enable tkpanel-copia.timer' }
  ],
  mio: []
};

const MODULOS = [
  { id: 'catalogo', n: 'Catálogo de apps', d: 'Sirve tus páginas en un contenedor y las lista como tarjetas.', tipo: 'módulo' },
  { id: 'trail', n: 'Trail', d: 'Guía por pasos: cada pieza que instalas queda como casilla hecha.', tipo: 'integración' },
  { id: 'copias', n: 'Copias automáticas', d: 'Copia diaria de las rutas declaradas, con retención.', tipo: 'módulo' },
  { id: 'cursos', n: 'Cursos', d: 'Tus cursos con su avance. Solo tiene sentido si los publicas.', tipo: 'personalización' },
  { id: 'lab', n: 'Laboratorio', d: 'Contenedores de práctica aislados para seguridad.', tipo: 'módulo' }
];

const ESTADO_MODULO = {
  pelado: { catalogo: false, trail: false, copias: false, cursos: false, lab: false },
  modulos: { catalogo: true, trail: true, copias: true, cursos: false, lab: false },
  mio: { catalogo: true, trail: true, copias: true, cursos: true, lab: true }
};

let modo = 'pelado';
let vista = 'resumen';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function kpi(k, v, pct, clase = '') {
  return `<div class="card kpi"><div class="k">${k}</div><div class="v">${v}</div>
    <div class="bar"><i class="${clase}" style="width:${pct}%"></i></div></div>`;
}

const METRICAS = {
  pelado: { cpu: '3 %', ram: '18 %', disco: '9 %', up: '3 min', cont: '2 arriba', copias: 'sin copias' },
  modulos: { cpu: '6 %', ram: '34 %', disco: '21 %', up: '2 días', cont: '5 arriba', copias: 'hace 6 h' },
  mio: { cpu: '8 %', ram: '54 %', disco: '35 %', up: '16 días', cont: '7 arriba · 2 abajo', copias: 'hace 2 h' }
};

function renderResumen() {
  const m = METRICAS[modo];
  const avisos = modo === 'pelado'
    ? `<div class="aviso">Todavía no hay nada instalado salvo TKPanel. Empieza por el acceso.</div>`
    : modo === 'mio'
      ? `<div class="aviso b">1 contenedor detenido desde hace 2 semanas: <b>bot-demo</b></div>`
      : '';
  const sug = SUGERENCIAS[modo].map((s) => `<div class="fila"><div><div class="nom">${esc(s.t)}</div>
      <div class="sub">${esc(s.d)}</div><div class="cmd">${esc(s.c)}</div></div></div>`).join('');
  return `${avisos}
    <div class="kpis">${kpi('CPU', m.cpu, 8)}${kpi('Memoria', m.ram, modo === 'mio' ? 54 : 34, modo === 'mio' ? 'w' : '')}
      ${kpi('Disco', m.disco, 35)}${kpi('Encendido', m.up, 100)}</div>
    <div class="sect"><h2>Estado</h2><span class="n">${esc(m.cont)}</span></div>
    <div class="card">${CONTENEDORES[modo].slice(0, 5).map(filaCont).join('')}</div>
    <div class="sect"><h2>Qué falta</h2><span class="n">${SUGERENCIAS[modo].length}</span></div>
    ${sug ? `<div class="card sug">${sug}</div>` : '<div class="pend">Nada pendiente. Todo lo del catálogo está instalado.</div>'}`;
}

function filaCont(c) {
  const d = c.mal ? 'b' : c.aviso ? 'w' : '';
  return `<div class="fila"><span class="dot ${d}"></span>
    <div><div class="nom">${esc(c.n)}${c.tags.map((t) => `<span class="tag ${t === 'protegido' ? 'w' : t.startsWith('datos fuera') || t === 'es tarjeta' ? 'ok' : 'i'}">${esc(t)}</span>`).join('')}</div>
    <div class="sub">${esc(c.img)}</div></div>
    <div class="fin">${esc(c.det)}</div></div>`;
}

function renderContenedores() {
  const l = CONTENEDORES[modo];
  return `<div class="sect"><h2>Contenedores</h2><span class="n">${l.length}</span></div>
    <div class="card">${l.map(filaCont).join('')}</div>
    <p class="pie">Solo lectura aquí. Las acciones se piden desde cada tarjeta, y las que tocan datos se confirman.</p>`;
}

function renderAplicaciones() {
  const l = APPS[modo];
  if (!l.length) return `<div class="sect"><h2>Aplicaciones</h2><span class="n">0</span></div>
    <div class="pend">Aún no hay ninguna. Se añaden con el alta de apps o con el catálogo.</div>`;
  return `<div class="sect"><h2>Aplicaciones</h2><span class="n">${l.length}</span></div>
    <div class="grid">${l.map((a) => `<div class="app"><div class="hd"><div class="ico">${esc(a.n[0])}</div>
      <div><div class="nm">${esc(a.n)}</div><div class="biz">${esc(a.b)}</div></div>
      <div class="st">● ${a.ms} ms</div></div>
      <div class="m">puerto ${esc(a.p)} · privada</div></div>`).join('')}</div>`;
}

function renderCopias() {
  if (modo === 'pelado') return `<div class="sect"><h2>Copias</h2><span class="n">0</span></div>
    <div class="pend">Sin copias todavía. La copia diaria es un módulo; se activa cuando tengas apps con rutas.</div>`;
  const filas = modo === 'mio'
    ? [['hoy 04:05', 'bk-20261212-040501', '221 ficheros · 2,1 MB', 'ok'], ['ayer 04:05', 'bk-20261211-040502', '221 ficheros · 2,1 MB', 'ok'],
       ['11 dic 04:05', 'bk-20261210-040500', '218 ficheros · 2,0 MB', 'ok']]
    : [['hoy 04:05', 'bk-20261212-040501', '96 ficheros · 640 KB', 'ok']];
  return `<div class="sect"><h2>Copias</h2><span class="n">${filas.length} guardadas</span></div>
    <div class="aviso">Copia diaria a las 04:05 · retención 7 días</div>
    <div class="card">${filas.map((f) => `<div class="fila"><span class="dot"></span>
      <div><div class="nom">${esc(f[1])}</div><div class="sub">${esc(f[2])}</div></div>
      <div class="fin">${esc(f[0])}</div></div>`).join('')}</div>
    <p class="pie">Las fotos completas de contenedor son aparte y solo se hacen si las pides.</p>`;
}

function renderRegistro() {
  const acciones = [
    ['10:24', 'Reiniciar apps-hub', 'hecho en 230 ms', 'a'],
    ['09:40', 'Copia apps-hub', 'hecha · 2,1 MB', 'a'],
    ['08:12', 'Detener lab-dvwa', 'hecho en 82 ms', 'a']
  ];
  const sucesos = modo === 'pelado'
    ? [['10:20', 'tkpanel-dockerproxy', 'arrancó por primera vez', 'a']]
    : modo === 'mio'
      ? [['04:11', 'apps-hub', 'dejó de responder (no conecta) · volvió a las 04:14', 'f'],
         ['02:30', 'hermes-agent', 'se paró solo: código 137 (sin memoria)', 'f'],
         ['00:05', 'tril-mcp', 'arrancó', 'a']]
      : [['06:02', 'trail', 'arrancó', 'a']];
  const fila = (x) => `<div class="fila"><span class="dot ${x[3] === 'f' ? 'b' : ''}"></span>
    <div><div class="nom">${esc(x[1])}</div><div class="sub">${esc(x[2])}</div></div>
    <div class="fin">${esc(x[0])}</div></div>`;
  return `<div class="sect"><h2>Acciones</h2><span class="n">lo que pediste tú</span></div>
    <div class="card">${acciones.map(fila).join('')}</div>
    <div class="sect"><h2>Sucesos</h2><span class="n">lo que pasó solo</span></div>
    <div class="card">${sucesos.map(fila).join('')}</div>
    <p class="pie">7 días de historial. El sondeo no se escribe aquí: solo mueve el estado de las tarjetas.</p>`;
}

function renderAcceso() {
  return `<div class="sect"><h2>Acceso</h2><span class="n">sin dominio</span></div>
    <div class="card">
      <div class="fila"><span class="dot"></span><div><div class="nom">Túnel privado</div>
        <div class="sub">tailscale serve · https://mi-servidor.tailnet.ts.net</div></div><div class="fin">activo</div></div>
      <div class="fila"><span class="dot ${modo === 'pelado' ? 'w' : ''}"></span><div><div class="nom">Dirección IP</div>
        <div class="sub">solo para SSH y diagnóstico</div></div><div class="fin">203.0.113.10</div></div>
      <div class="fila"><span class="dot"></span><div><div class="nom">Certificado</div>
        <div class="sub">lo pone el túnel, sin comprar dominio</div></div><div class="fin">automático</div></div>
    </div>
    <p class="pie">No hace falta dominio, ni DNS, ni abrir puertos. Ese es el camino corto para empezar.</p>`;
}

function renderAjustes() {
  return `<div class="sect"><h2>Ajustes</h2><span class="n">del panel, no del sistema</span></div>
    <div class="card">
      <div class="fila"><div><div class="nom">Agente del host</div><div class="sub">puerto 8794 · firmado</div></div><div class="fin">conectado</div></div>
      <div class="fila"><div><div class="nom">Sondeo</div><div class="sub">cada 60 s · solo para el estado</div></div><div class="fin">activo</div></div>
      <div class="fila"><div><div class="nom">Retención del registro</div><div class="sub">acciones y sucesos</div></div><div class="fin">7 días</div></div>
      <div class="fila"><div><div class="nom">Herramientas del sistema</div><div class="sub">/etc, systemd y cortafuegos quedan fuera del panel</div></div><div class="fin">—</div></div>
    </div>`;
}

function renderModulos() {
  const est = ESTADO_MODULO[modo];
  const puestos = MODULOS.filter((m) => est[m.id]).length;
  $('#n-mod').textContent = `${puestos} de ${MODULOS.length}`;
  $('#lista-modulos').innerHTML = MODULOS.map((m) => {
    const on = est[m.id];
    const tipo = m.tipo === 'integración' ? 'i' : m.tipo === 'personalización' ? 'w' : '';
    return `<div class="card mod"><div class="cab"><span class="nm">${esc(m.n)}</span>
      <span class="tag ${on ? 'ok' : ''}" style="margin-left:auto">${on ? 'puesto' : m.tipo}</span></div>
      <div class="d">${esc(m.d)}</div>
      <div class="pie2">${on ? 'se puede quitar sin tocar el resto' : 'añadirlo no cambia el esqueleto'}</div>
      <span class="boton ${on ? '' : 'pri'}">${on ? 'Ver' : 'Instalar'}</span></div>`;
  }).join('');
}

function pintar() {
  $('#tabs').innerHTML = VISTAS.map(([id, t]) => `<button class="tab ${id === vista ? 'on' : ''}" data-v="${id}">${t}</button>`).join('');
  const f = { resumen: renderResumen, contenedores: renderContenedores, aplicaciones: renderAplicaciones,
    copias: renderCopias, registro: renderRegistro, acceso: renderAcceso, ajustes: renderAjustes }[vista];
  $('#vista').innerHTML = f();
  renderModulos();
}

document.addEventListener('click', (ev) => {
  const m = ev.target.closest('[data-modo]');
  if (m) {
    modo = m.dataset.modo;
    document.querySelectorAll('[data-modo]').forEach((b) => b.classList.toggle('on', b === m));
    pintar();
    return;
  }
  const t = ev.target.closest('[data-v]');
  if (t) { vista = t.dataset.v; pintar(); }
});

pintar();
