const http = require('node:http');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

const dashboard = readFileSync(__dirname + '/index.html');
const events = [];
let active = 0;
const poolSize = process.argv.includes('--pool') ? 5 : Infinity;
let busy = 0;
const queue = [];
const telemetry = process.argv.includes('--otel') ? require('./telemetry')(snapshot) : null;

function pruneEvents() {
  const now = Date.now();
  while (events.length && events[0].time <= now - 30000) events.shift();
}

function snapshot() {
  pruneEvents();
  const durations = events.map(e => e.ms).sort((a, b) => a - b);
  const errors = events.filter(e => e.status >= 500).length;
  return {
    instrumented: Boolean(telemetry), active, queued: queue.length, count: events.length, errors,
    p95: durations[Math.ceil(durations.length * 0.95) - 1] ?? null,
    recent: events.slice(-10).reverse()
  };
}

function json(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const [path, query] = req.url.split('?');
  if (path === '/') {
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    return res.end(dashboard);
  }
  if (path === '/metrics') return json(res, 200, snapshot());
  if (path !== '/api/products' || req.method !== 'GET') return json(res, 404, {});

  // Measure only the API. Dashboard polling must not inflate the request rate.
  const start = performance.now();
  const id = randomUUID();
  const requested = new URLSearchParams(query).get('mode');
  const mode = ['slow', 'error'].includes(requested) ? requested : 'normal';
  const span = telemetry?.begin(id, mode);
  if (span) res.setHeader('X-Trace-Id', span.traceId);
  active++;
  res.setHeader('X-Request-Id', id);
  res.once('close', () => {
    active--;
    if (!res.writableFinished) return span?.finish();
    const event = {
      time: Date.now(), id, route: 'GET /api/products',
      mode, traceId: span?.traceId,
      status: res.statusCode, ms: Math.round(performance.now() - start)
    };
    span?.finish(event);
    events.push(event);
    pruneEvents();
    console.log(JSON.stringify(event));
  });

  // Hand a released slot directly to the oldest waiting request.
  if (busy >= poolSize) {
    span?.waitStart();
    await new Promise(resolve => queue.push(resolve));
  } else {
    busy++;
  }
  try {
    span?.lookupStart();
    await sleep(mode === 'slow' ? 1500 : 50);
    span?.lookupDone();
  } finally {
    if (queue.length) queue.shift()();
    else busy--;
  }
  if (mode === 'error') return json(res, 500, {error: 'Simulated catalog failure'});
  json(res, 200, [{id: 1, name: 'Notebook'}]);
});

if (require.main === module) {
  const port = telemetry ? 3002 : 3000;
  server.listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + port));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => telemetry?.shutdown()));
  }
}
module.exports = server;
