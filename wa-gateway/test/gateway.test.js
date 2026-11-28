import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SessionManager } from '../src/sessionManager.js';
import { useRedisAuthState } from '../src/redisAuthState.js';

test('normaliza numeros y conserva identificadores de WhatsApp', () => {
  const manager = new SessionManager(null, '', '');
  assert.equal(manager.formatJid('3001234567'), '573001234567@s.whatsapp.net');
  assert.equal(manager.formatJid('573001234567@s.whatsapp.net'), '573001234567@s.whatsapp.net');
  assert.equal(manager.formatJid('123456789@lid'), '123456789@lid');
});

test('no crea otro socket mientras existe un QR', async () => {
  const manager = new SessionManager(null, '', '');
  manager.sessions.set('prueba', { status: 'qr_ready', reconnectAttempts: 0 });
  assert.equal((await manager.startSession('prueba')).status, 'qr_ready');
});

test('Redis propaga errores individuales del pipeline', async () => {
  const error = new Error('escritura fallida');
  const pipeline = {
    hset() {},
    hdel() {},
    async exec() { return [[error, null]]; },
  };
  const redis = {
    async get() { return null; },
    pipeline() { return pipeline; },
  };
  const { state } = await useRedisAuthState(redis, 'prueba');
  await assert.rejects(state.keys.set({ session: { id: { value: 1 } } }), /escritura fallida/);
});

test('detiene la reconexion despues de cinco intentos fallidos', async () => {
  const timers = [];
  const sockets = [];
  const events = [];
  const redis = { async get() { return null; } };
  const manager = new SessionManager(redis, '', '', {
    createSocket() {
      const sock = { ev: new EventEmitter(), end() {} };
      sockets.push(sock);
      return sock;
    },
    schedule(fn, delay) {
      const timer = { fn, delay };
      timers.push(timer);
      return timer;
    },
  });
  manager.getWaVersion = async () => [2, 3000, 1];
  manager.emitWebhook = async (event) => { events.push(event); };
  await manager.startSession('prueba');

  for (let attempt = 1; attempt <= 5; attempt++) {
    const handler = sockets.at(-1).ev.listeners('connection.update')[0];
    await handler({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
    assert.equal(manager.getStatus('prueba').reconnectAttempts, attempt);
    assert.equal(timers.at(-1).delay, Math.min(3000 * 2 ** (attempt - 1), 60000));
    timers.at(-1).fn();
    await new Promise((resolve) => setImmediate(resolve));
  }

  const handler = sockets.at(-1).ev.listeners('connection.update')[0];
  await handler({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
  assert.equal(manager.getStatus('prueba').status, 'error');
  assert.equal(manager.getStatus('prueba').reconnectAttempts, 5);
  assert.equal(timers.length, 5);
  assert.equal(events.at(-1).event, 'session.error');
});
