// Doble de prueba del proxy de socket de Docker (para probar el agente sin Docker).
//   node fake-docker.cjs [puerto]
const http = require('node:http');

const PUERTO = Number(process.argv[2] || 2385);
const estado = {
  'demo-app': { Running: true, Status: 'running', StartedAt: '2026-12-10T18:00:00Z', RestartCount: 0, imagen: 'nginx:alpine',
    mount: { Type: 'bind', Source: '/etc', Destination: '/etc/nginx/conf.d' } },
  'demo-otra': { Running: true, Status: 'running', StartedAt: '2026-12-11T08:00:00Z', RestartCount: 2, imagen: 'demo:1.0',
    montajes: [{ Type: 'volume', Name: 'vol-demo', Destination: '/data' }] },
  'demo-publico': { Running: true, Status: 'running', StartedAt: '2026-12-11T09:00:00Z', RestartCount: 0, imagen: 'demo:3.0',
    privilegiado: true, puertos: { '9000/tcp': [{ HostIp: '0.0.0.0', HostPort: '9000' }] } },
  'demo-parada': { Running: false, Status: 'exited', StartedAt: '2026-12-09T10:00:00Z', RestartCount: 5, imagen: 'demo:2.1', oom: true, exitCode: 137 },
  'demo-rota': { Running: true, Status: 'running', StartedAt: '2026-12-10T18:00:00Z', RestartCount: 0, imagen: 'nginx:alpine',
    mount: { Type: 'bind', Source: '/srv/no-existe/default.conf', Destination: '/etc/nginx/conf.d/default.conf' } }
};

const llamadas = [];

const linea = (t) => new Date().toISOString() + ' ' + t;
const REGISTRO = [
  linea('GET / 200 4ms'),
  linea('GET /apps.json 200 2ms'),
  linea('POST /healthz 200 1ms'),
  linea('GET /favicon.ico 404 1ms')
];

function marco(texto) {
  const cuerpo = Buffer.from(texto, 'utf8');
  const cab = Buffer.alloc(8);
  cab[0] = 1;
  cab.writeUInt32BE(cuerpo.length, 4);
  return Buffer.concat([cab, cuerpo]);
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  // Listado de contenedores, como /containers/json de Docker.
  if (url === '/containers/json') {
    const lista = Object.entries(estado).map(([nombre, c]) => ({
      Names: ['/' + nombre],
      Image: c.imagen,
      State: c.Running ? 'running' : 'exited',
      Status: (c.Running ? 'Up 2 hours' : 'Exited (0) 3 hours ago') + (nombre === 'demo-app' ? ' (healthy)' : ''),
      Id: 'id-' + nombre + '-1234567890',
      Ports: [{ PublicPort: 8081, PrivatePort: 80, Type: 'tcp' }]
    }));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(lista));
  }
  if (url === '/_llamadas') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(llamadas));
  }
  const crear = url.match(/^\/containers\/create$/);
  if (crear) {
    let cuerpo = '';
    req.on('data', (t) => { cuerpo += t; });
    return req.on('end', () => {
      const nombre = decodeURIComponent(req.url.split('name=')[1] || 'nuevo');
      llamadas.push({ tipo: 'create', nombre, cuerpo: JSON.parse(cuerpo || '{}') });
      estado[nombre] = { Running: false, Status: 'created', StartedAt: null, RestartCount: 0, imagen: JSON.parse(cuerpo || '{}').Image };
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ Id: 'id-' + nombre + '-1234567890' }));
    });
  }
  const m = url.match(/^\/containers\/([^/]+)(?:\/(json|start|stop|restart|logs|export|rename))?$/);
  if (!m) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"not found"}'); return; }
  const nombre = decodeURIComponent(m[1]);
  const accion = m[2];
  // El agente puede dirigirse por Id: 'id-<nombre>-1234567890'.
  const c = estado[nombre] || estado[nombre.replace(/^id-/, '').replace(/-1234567890$/, '')];
  if (!c) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"No such container"}'); return; }

  if (accion === 'export') {
    res.writeHead(200, { 'content-type': 'application/x-tar' });
    return res.end(Buffer.from('contenido-de-sistema-falso'));
  }
  if (accion === 'rename') {
    llamadas.push({ tipo: 'rename', nombre, nuevo: decodeURIComponent(req.url.split('name=')[1] || '') });
    res.writeHead(204);
    return res.end();
  }
  if (accion === 'start' || accion === 'stop' || accion === 'restart') {
    llamadas.push({ tipo: accion, nombre });
    c.Running = accion !== 'stop';
    res.writeHead(204);
    return res.end();
  }
  if (!accion || accion === 'json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      Id: 'id-' + nombre + '-1234567890', Name: '/' + nombre, RestartCount: c.RestartCount, Created: '2026-12-01T00:00:00Z',
      State: { Running: c.Running, Status: c.Status, StartedAt: c.StartedAt,
        ExitCode: c.Running ? 0 : (c.exitCode ?? 137), OOMKilled: !!c.oom,
        FinishedAt: c.Running ? '0001-01-01T00:00:00Z' : '2026-12-12T04:11:00Z', Error: '' },
      Config: { Image: c.imagen, Env: ['A=1'], Cmd: ['nginx'], Labels: {} },
      HostConfig: {
        RestartPolicy: { Name: 'unless-stopped' },
        PortBindings: c.puertos || { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8081' }] },
        Memory: c.privilegiado ? 0 : 67108864,
        PidsLimit: c.privilegiado ? 0 : 100,
        CapDrop: c.privilegiado ? [] : ['ALL'],
        CapAdd: c.privilegiado ? ['SYS_ADMIN'] : [],
        Privileged: !!c.privilegiado,
        ReadonlyRootfs: false,
        Tmpfs: {}
      },
      NetworkSettings: {
        Ports: c.puertos || { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8081' }] },
        Networks: { lab_internal: {} }
      },
      Mounts: c.montajes || (c.mount ? [c.mount] : [])
    }));
  }
  if (accion === 'logs') {
    res.writeHead(200, { 'content-type': 'application/vnd.docker.raw-stream' });
    return res.end(Buffer.concat(REGISTRO.map((l) => marco(l + '\n'))));
  }
  if (accion === 'stop') { c.Running = false; c.Status = 'exited'; }
  if (accion === 'start') { c.Running = true; c.Status = 'running'; }
  if (accion === 'restart') { c.RestartCount += 1; c.Running = true; c.Status = 'running'; }
  res.writeHead(204).end();
}).listen(PUERTO, '127.0.0.1', () => console.log('docker falso en 127.0.0.1:' + PUERTO));