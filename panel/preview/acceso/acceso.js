// Tres pantallas del acceso: bienvenida, alta del autenticador y día a día.
const PASOS = {
  1: `<div class="card">
      <h2>Antes de nada, tu acceso</h2>
      <p>TKPanel no tiene contraseñas: entra quien tiene el código de tu aplicación de autenticación.
         Todo se genera aquí, en tu servidor, y no viaja a ningún sitio.</p>
      <div class="paso"><span class="num on">1</span><div><p>Generar un secreto solo para este servidor.</p></div></div>
      <div class="paso"><span class="num">2</span><div><p>Enseñártelo una vez, con un QR y diez códigos de recuperación.</p></div></div>
      <div class="paso"><span class="num">3</span><div><p>Confirmar que funciona antes de dejarte entrar.</p></div></div>
      <div class="boton" data-ir="2">Empezar</div>
      <div class="aviso b">Si nadie ha configurado el acceso todavía, el panel solo escucha en el túnel:
        nadie de fuera puede llegar a esta pantalla.</div>
    </div>`,

  2: `<div class="card">
      <h2>Escanea y guarda</h2>
      <p>Abre tu aplicación de autenticación —Aegis, Google Authenticator, Bitwarden, 1Password, la que uses—
         y escanea este código. Cada instalación tiene el suyo: el de tu servidor no sirve en otro.</p>
      <img class="qr" src="qr.svg" alt="QR de ejemplo">
      <p style="text-align:center;font-size:11.5px;color:var(--dim2)">¿No puedes escanear? Escribe el secreto a mano:</p>
      <div class="secreto">JBSW Y3DP EHPK 3PXP</div>
      <div class="aviso">Guarda estos diez códigos de recuperación fuera del móvil. Sirven una vez cada uno,
        y son la única forma de entrar si pierdes el teléfono.</div>
      <div class="codigos">${['7F2K-9QX1', 'P4M8-2ZR6', 'H6T3-5WN9', 'B1Y7-4KC2', 'R9D5-8LV3',
        'M2G6-7PX4', 'W5J1-3QT8', 'C8N4-6ZK5', 'L3V9-1HB7', 'T7Q2-5MD6']
        .map((c) => `<span>${c}</span>`).join('')}</div>
      <div class="boton" data-ir="3">Ya lo he escaneado</div>
      <div class="boton sec">Copiar códigos</div>
    </div>`,

  3: `<div class="card">
      <h2>Entrar</h2>
      <p>Escribe el código de seis dígitos de tu aplicación. Cambia cada 30 segundos.</p>
      <div class="codigo">${[0, 1, 2, 3, 4, 5].map((i) => `<input class="f" maxlength="1" value="${'481902'[i]}">`).join('')}</div>
      <div class="aviso b">Aquí es donde hoy no hay pantalla en tu panel: el secreto está escrito
        en su configuración y el formulario solo dice «escribe el código».</div>
      <div class="boton">Entrar</div>
      <div class="boton sec">He perdido el móvil</div>
      <p class="ojo">El QR de esta maqueta es de ejemplo y no abre nada.</p>
    </div>`
};

let paso = 1;
function pintar() {
  document.querySelector('#vista').innerHTML = PASOS[paso];
  document.querySelectorAll('[data-paso]').forEach((b) => b.classList.toggle('on', Number(b.dataset.paso) === paso));
}

document.addEventListener('click', (ev) => {
  const p = ev.target.closest('[data-paso]');
  if (p) { paso = Number(p.dataset.paso); pintar(); return; }
  const ir = ev.target.closest('[data-ir]');
  if (ir) { paso = Number(ir.dataset.ir); pintar(); }
});

pintar();
