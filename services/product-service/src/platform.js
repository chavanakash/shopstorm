// Cross-cutting concerns: metrics, probes and graceful shutdown.
import express from 'express';
import client from 'prom-client';

client.collectDefaultMetrics();
const duration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
});

export function createApp({ ready }) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.send('ok'));
  app.get('/readyz', async (_req, res) => {
    try { await ready(); res.send('ok'); } catch { res.status(503).send('not ready'); }
  });
  app.get('/metrics', async (_req, res) => {
    res.type(client.register.contentType).send(await client.register.metrics());
  });
  app.use((req, res, next) => {
    const end = duration.startTimer();
    res.on('finish', () => end({ method: req.method, route: req.route?.path ?? 'unmatched', status: res.statusCode }));
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  return app;
}

export function start(app, name, close) {
  app.use((_req, res) => res.status(404).json({ error: 'not found' }));
  app.use((err, _req, res, _next) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'internal error' : err.message });
  });
  const server = app.listen(process.env.PORT ?? 8080, () => console.log(`${name} listening`));
  process.on('SIGTERM', () => server.close(async () => { await close(); process.exit(0); }));
  return server;
}
