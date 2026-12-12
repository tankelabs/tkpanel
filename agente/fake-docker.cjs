// Doble de prueba del proxy de socket de Docker (para probar el agente sin Docker).
//   node fake-docker.cjs [puerto]
const http = require('node:http');

const PUERTO = Number(process.argv[2] || 2385);
const estado = {
  'demo-app': { Running: true, Status: 'running', StartedAt: '2026-12-10T18:00:00Z', RestartCount: 0, imagen: 'nginx:alpine',
    mount: { Type: 'bind', Source: '/etc', Destination: '/etc/nginx/conf.d' } },
  'demo-otra': { Running: true, Status: 'running', StartedAt: '2026-12-11T08:00:00Z', RestartCount: 2, imagen: 'demo:1.0' },
  'demo-parada': { Running: false, Status: 'exited', StartedAt: '2026-12-09T10:00:00Z', RestartCount: 5, imagen: 'demo:2.1' },
  'demo-rota': { Running: true, Status: 'running', StartedAt: '2026-12-10T18:00:00Z', RestartCount: 0, imagen: 'nginx:alpine',
    mount: { Type: 'bind', Source: '/srv/no-existe/default.conf', Destination: '/etc/nginx/conf.d/default.conf' } }
};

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
      Ports: [{ PublicPort: 8081, PrivatePort: 80, Type: 'tcp' }]
    }));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(lista));
  }
  const m = url.match(/^\/containers\/([^/]+)(?:\/(json|start|stop|restart|logs))?$/);
  if (!m) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"not found"}'); return; }
  const nombre = decodeURIComponent(m[1]);
  const accion = m[2];
  const c = estado[nombre];
  if (!c) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"No such container"}'); return; }

  if (!accion || accion === 'json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ Name: '/' + nombre, RestartCount: c.RestartCount, State: { Running: c.Running, Status: c.Status, StartedAt: c.StartedAt }, Config: { Image: c.imagen }, Mounts: c.mount ? [c.mount] : [] }));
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