// Alta y entrada del panel propio. Sin dependencias: lo que necesita cada
// pantalla lo pide a /api/acceso y lo pinta aquí.
const $ = (s) => document.querySelector(s);
const modo = document.body.dataset.modo;
const caja = $('#caja');

const pedir = async (ruta, datos = null) => {
  const r = await fetch(ruta, {
    method: datos ? 'POST' : 'GET',
    headers: datos ? { 'content-type': 'application/json' } : {},
    body: datos ? JSON.stringify(datos) : undefined,
    credentials: 'same-origin'
  });
  return { codigo: r.status, json: await r.json().catch(() => ({})) };
};

const cabecera = (titulo, texto) => `<div class="logo"><span class="mark">TK</span> TKPanel</div>
  <h1>${titulo}</h1><p>${texto}</p>`;

function pantallaEntrar(extra = '') {
  caja.innerHTML = `${cabecera('Entrar', 'Escribe el código de seis dígitos de tu aplicación de autenticación.')}
    <div class="card">
      <input id="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
      <label class="rec"><input type="checkbox" id="recordar" checked style="width:auto;margin:0"> Recordar este dispositivo 30 días</label>
      <button id="entrar">Entrar</button>
      <button class="sec" id="recuperacion">He perdido el móvil</button>
      <div id="estado">${extra}</div>
    </div>
    <p class="pie">Sin contraseñas: el código lo genera tu móvil y aquí solo se comprueba.</p>`;

  $('#entrar').onclick = async () => {
    const codigo = $('#codigo').value.trim();
    if (!codigo) return;
    $('#entrar').disabled = true;
    const { codigo: c, json } = await pedir('/api/acceso/entrar', { codigo, recordar: $('#recordar').checked });
    $('#entrar').disabled = false;
    if (c === 200) { location.href = '/'; return; }
    $('#estado').innerHTML = `<div class="aviso err">${json.error || 'no se pudo entrar'}</div>`;
  };
  $('#codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#entrar').click(); });
  $('#recuperacion').onclick = () => {
    $('#codigo').placeholder = 'XXXXX-XXXXX';
    $('#codigo').setAttribute('maxlength', '11');
    $('#codigo').focus();
    $('#estado').innerHTML = '<div class="aviso">Escribe uno de tus códigos de recuperación. Cada uno sirve una sola vez.</div>';
  };
}

async function pantallaAlta() {
  const { json: estado } = await pedir('/api/acceso/estado');
  if (estado.hayUsuario && estado.confirmado) { location.href = '/acceso'; return; }

  if (!estado.hayUsuario) {
    caja.innerHTML = `${cabecera('Tu acceso', 'TKPanel no tiene contraseñas. Va a generar un secreto solo para este servidor y te lo va a enseñar una única vez.')}
      <div class="card">
        <p>Después lo escaneas con tu aplicación de autenticación y guardas diez códigos de recuperación. Sin ellos, un móvil perdido es un panel perdido.</p>
        <button id="empezar">Generar mi acceso</button>
      </div>`;
    $('#empezar').onclick = async () => {
      $('#empezar').disabled = true;
      const { codigo, json } = await pedir('/api/acceso/alta', {});
      if (codigo !== 200) {
        caja.innerHTML = `${cabecera('Tu acceso', 'No se pudo generar.')}<div class="card"><div class="aviso err">${json.error || codigo}</div></div>`;
        return;
      }
      pintarSecreto(json);
    };
    return;
  }
  pantallaConfirmar();
}

function pintarSecreto(d) {
  caja.innerHTML = `${cabecera('Escanea y guarda', 'Abre tu aplicación de autenticación y escanea el código. Cada instalación tiene el suyo.')}
    <div class="card">
      ${d.qr ? `<div class="qr">${d.qr}</div>` : '<div class="aviso">Sin generador de QR: escribe el secreto a mano en tu aplicación.</div>'}
      <p style="text-align:center;font-size:11px;color:var(--dim2)">Secreto para escribir a mano:</p>
      <div class="secreto">${d.secreto.match(/.{1,4}/g).join(' ')}</div>
      <div class="aviso">Guarda estos diez códigos fuera del móvil. Cada uno sirve una vez y son la única vuelta si pierdes el teléfono.</div>
      <div class="codigos">${d.codigos.map((c) => `<span>${c}</span>`).join('')}</div>
      <button id="listo">Ya lo he guardado</button>
    </div>`;
  $('#listo').onclick = () => pantallaConfirmar();
}

function pantallaConfirmar(error = '') {
  caja.innerHTML = `${cabecera('Confirma el código', 'Escribe el código que muestra ahora tu aplicación, para comprobar que la alta ha funcionado.')}
    <div class="card">
      <input id="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
      <button id="confirmar">Confirmar y entrar</button>
      ${error ? `<div class="aviso err">${error}</div>` : ''}
    </div>`;
  $('#confirmar').onclick = async () => {
    const { codigo, json } = await pedir('/api/acceso/confirmar', { codigo: $('#codigo').value.trim() });
    if (codigo === 200) { location.href = '/'; return; }
    pantallaConfirmar(json.error || 'código inválido');
  };
  $('#codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#confirmar').click(); });
}

if (modo === 'entrar') {
  pedir('/api/acceso/estado').then(({ json }) => {
    if (!json.hayUsuario || !json.confirmado) { location.href = '/alta'; return; }
    pantallaEntrar();
  });
} else {
  pantallaAlta();
}
