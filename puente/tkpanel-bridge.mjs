// TKPanel · puente firmado entre el panel privado y el agente local.
// El panel no ejecuta nada: solo reenvía verbos cerrados con firma HMAC.
// Uso desde server.mjs:
//   import {tkpanelBridge,tkpanelBSecret} from './tkpanel-bridge.mjs';
//   app.use('/api/tkpanel',authed,tkpanelBridge({agente:'http://127.0.0.1:8791',secreto:tkpanelBSecret()}));
import crypto from 'node:crypto';
import fs from 'node:fs';

const VERBOS = new Set(['contenedores', 'foto', 'fotos', 'recrear', 'ps', 'health', 'logs', 'up', 'down', 'restart', 'copias', 'backup', 'restore', 'deploy']);

// El secreto es el mismo fichero para el panel y para el agente del host:
// La ruta se toma de TKPANEL_SECRET_FILE. Se lee en cada petición para que
// rotarlo no exija reiniciar nada.

export function tkpanelBSecret() {
  try {
    const s = fs.readFileSync(process.env.TKPANEL_SECRET_FILE || '/etc/tkpanel/secret', 'utf8').trim();
    return s || null;
  } catch {
    return null;
  }
}

// La puerta de enlace del contenedor es la IP del host en la red de Docker.
// Se lee de /proc/net/route para que un cambio de subred no rompa el puente.
export function puertaEnlace() {
  try {
    const lineas = fs.readFileSync('/proc/net/route', 'utf8').trim().split('\n').slice(1);
    for (const l of lineas) {
      const c = l.trim().split(/\s+/);
      if (c[1] === '00000000' && c[2]) {
        const bytes = [0, 2, 4, 6].map((i) => parseInt(c[2].substr(i, 2), 16)).reverse();
        return bytes.join('.');
      }
    }
  } catch {}
  return '127.0.0.1';
}

export function tkpanelBridge({ agente, secreto } = {}) {
  // El puerto del agente se puede fijar por entorno para no chocar con otro
  // servicio que ya publique 8791 en el host.
  const puertoAgente = Number(process.env.TKPANEL_AGENTE_PUERTO || 8791);
  const destino = () => agente || ('http://' + puertaEnlace() + ':' + puertoAgente);
  return async (req, res) => {
    const AGENTE = destino();
    const verbo = String(req.params?.verbo || req.path.replace(/^\//, '') || '');
    const clave = typeof secreto === 'function' ? secreto() : (secreto || tkpanelBSecret());

    if (verbo === 'estado' && req.method === 'GET') {
      try {
        const r = await fetch(`${AGENTE}/api/v1/estado`, { signal: AbortSignal.timeout(4000) });
        return res.status(r.status).json(await r.json());
      } catch {
        return res.status(503).json({ ok: false, error: 'el agente no responde' });
      }
    }
    if (verbo === 'auditoria' && req.method === 'GET') {
      if (!clave) return res.status(503).json({ ok: false, error: 'agente no instalado' });
      try {
        const r = await fetch(`${AGENTE}/api/v1/auditoria`, { signal: AbortSignal.timeout(4000) });
        return res.status(r.status).json(await r.json());
      } catch {
        return res.status(503).json({ ok: false, error: 'el agente no responde' });
      }
    }
    if (!VERBOS.has(verbo)) {
      return res.status(400).json({ ok: false, error: 'verbo no permitido' });
    }
    if (!clave) {
      return res.status(503).json({ ok: false, error: 'el agente no está instalado en este servidor' });
    }

    try {
      let cuerpo;
      const datos = req.body && typeof req.body === 'object' ? req.body : {};
      cuerpo = JSON.stringify(datos);
      if (!cuerpo.length || cuerpo.length > 8192) {
        return res.status(413).json({ ok: false, error: 'cuerpo grande' });
      }
      const ts = Date.now();
      const nonce = crypto.randomBytes(16).toString('hex');
      const firma = crypto.createHmac('sha256', clave).update(`${ts}.${nonce}.${cuerpo}`).digest('hex');
      const r = await fetch(`${AGENTE}/api/v1/${verbo}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-tk-timestamp': String(ts),
          'x-tk-nonce': nonce,
          'x-tk-signature': firma
        },
        body: cuerpo,
        signal: AbortSignal.timeout(6000)
      });
      const json = await r.json().catch(() => ({ ok: false, error: 'respuesta ilegible' }));
      return res.status(r.status).json(json);
    } catch (e) {
      const motivo = e?.name === 'TimeoutError' ? 'el agente no respondió a tiempo' : 'el agente no responde';
      return res.status(503).json({ ok: false, error: motivo });
    }
  };
}