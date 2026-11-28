import express from 'express';
import Redis from 'ioredis';
import { SessionManager } from './sessionManager.js';

const PORT = Number(process.env.PORT || 3001);
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379/0';
const INTERNAL_API_KEY =
  process.env.INTERNAL_API_KEY || 'cambia-esta-clave-secreta';
const WEBHOOK_URL = process.env.WEBHOOK_URL || '';

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const manager = new SessionManager(redis, WEBHOOK_URL, INTERNAL_API_KEY);
const app = express();

app.use(express.json({ limit: '2mb' }));

// Validacion basica de tenantId para prevenir inyeccion en claves Redis
function isValidTenantId(tenantId) {
  return /^[a-zA-Z0-9_-]{2,64}$/.test(tenantId);
}

// Middleware de autenticacion interna
app.use((req, res, next) => {
  if (req.path === '/health') return next();
  const key = req.headers['x-api-key'] || req.query.key;
  if (key !== INTERNAL_API_KEY) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  next();
});

app.get('/health', async (_req, res) => {
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  let redisOk = false;
  try {
    redisOk = (await redis.ping()) === 'PONG';
  } catch {
    redisOk = false;
  }
  res.status(redisOk ? 200 : 503).json({
    ok: redisOk,
    service: 'barberia-wa-gateway',
    redis: redisOk ? 'up' : 'down',
    memoryMB: memMB,
    activeSessions: manager.listSessions().length,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get('/sessions', (_req, res) => {
  res.json({ sessions: manager.listSessions() });
});

app.post('/sessions/:tenantId/start', async (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido (usa a-z, 0-9, -, _)' });
  }
  try {
    const data = await manager.startSession(tenantId);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/sessions/:tenantId/restart', async (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido' });
  }
  try {
    const data = await manager.startSession(tenantId, { forceRestart: true });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/sessions/:tenantId/status', (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido' });
  }
  res.json(manager.getStatus(tenantId));
});

// Vista HTML rapida para pruebas y escaneo de QR directo en navegador
app.get('/sessions/:tenantId/qr-view', (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).send('tenantId invalido');
  }
  const s = manager.getStatus(tenantId);
  if (s.status === 'open') {
    return res.send(
      `<div style="font-family:sans-serif;text-align:center;margin-top:40px">
        <h2 style="color:#16a34a">Barberia "${s.tenantId}" conectada</h2>
        <p>Numero vinculado: <b>${s.phone}</b></p>
      </div>`
    );
  }
  if (!s.qrDataUrl) {
    return res.send(
      `<meta http-equiv="refresh" content="3">
      <div style="font-family:sans-serif;text-align:center;margin-top:40px">
        <p>Estado actual: <b>${s.status}</b>. Generando codigo QR...</p>
      </div>`
    );
  }
  res.send(`
    <meta http-equiv="refresh" content="15">
    <div style="font-family:sans-serif;text-align:center;margin-top:40px">
      <h2>Escanea con el WhatsApp de "${s.tenantId}"</h2>
      <img src="${s.qrDataUrl}" style="width:280px;border:1px solid #ccc;border-radius:12px" />
      <p style="color:#666;font-size:13px">WhatsApp -> Dispositivos vinculados -> Vincular un dispositivo</p>
    </div>
  `);
});

app.get('/sessions/:tenantId/check-number/:phone', async (req, res) => {
  const { tenantId, phone } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido' });
  }
  try {
    const info = await manager.checkNumber(tenantId, phone);
    res.json(info);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/sessions/:tenantId/send', async (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido' });
  }
  const { to, text, imageUrl, simulateTyping } = req.body || {};
  if (!to || (!text && !imageUrl)) {
    return res
      .status(400)
      .json({ error: 'Debes enviar "to" y al menos "text" o "imageUrl".' });
  }
  try {
    const result = await manager.sendMessage(tenantId, to, {
      text,
      imageUrl,
      simulateTyping: simulateTyping !== false,
    });
    res.json({ ok: true, messageId: result?.key?.id || null });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/sessions/:tenantId', async (req, res) => {
  const { tenantId } = req.params;
  if (!isValidTenantId(tenantId)) {
    return res.status(400).json({ error: 'tenantId invalido' });
  }
  try {
    await manager.deleteSession(tenantId);
    res.json({ ok: true, tenantId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Evita que un error de red aislado en una barberia tumbe todo el proceso
process.on('unhandledRejection', (err) => console.error('[UNHANDLED]', err));

const server = app.listen(PORT, async () => {
  console.log(`wa-gateway corriendo en puerto ${PORT}`);
  await manager.restoreActiveSessions();
});

const shutdown = async () => {
  console.log('Cerrando wa-gateway...');
  server.close();
  await redis.quit();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
