import baileys, {
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  proto,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import { useRedisAuthState } from './redisAuthState.js';

const makeWASocket = typeof baileys === 'function' ? baileys : baileys.default;
const waLogger = pino({ level: process.env.WA_LOG_LEVEL || 'warn' });

const MAX_RECONNECT_ATTEMPTS = 5;
const VERSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const WEBHOOK_RETRIES = 2;

/**
 * Cache en memoria con TTL compatible con la interfaz CacheStore de Baileys
 * (msgRetryCounterCache y userDevicesCache) para manejar reintentos Signal.
 */
class TtlCacheStore {
  constructor(ttlMs = 10 * 60 * 1000, maxSize = 2000) {
    this.ttlMs = ttlMs;
    this.maxSize = maxSize;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value) {
    if (this.store.size >= this.maxSize && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  del(key) {
    this.store.delete(key);
  }

  flushAll() {
    this.store.clear();
  }
}

export class SessionManager {
  constructor(redis, webhookUrl, internalApiKey, { createSocket = makeWASocket, schedule = setTimeout } = {}) {
    this.redis = redis;
    this.webhookUrl = webhookUrl;
    this.internalApiKey = internalApiKey;
    this.createSocket = createSocket;
    this.schedule = schedule;
    this.sessions = new Map();
    this.cachedVersion = null;
    this.versionFetchedAt = 0;
  }

  async getWaVersion() {
    const now = Date.now();
    if (!this.cachedVersion || now - this.versionFetchedAt > VERSION_TTL_MS) {
      const { version } = await fetchLatestBaileysVersion();
      this.cachedVersion = version;
      this.versionFetchedAt = now;
    }
    return this.cachedVersion;
  }

  async emitWebhook(payload) {
    const enriched = {
      ...payload,
      emittedAt: new Date().toISOString(),
    };

    if (!this.webhookUrl) {
      console.log('[WEBHOOK LOCAL]', JSON.stringify(enriched));
      return;
    }

    for (let attempt = 1; attempt <= WEBHOOK_RETRIES + 1; attempt += 1) {
      try {
        const res = await fetch(this.webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.internalApiKey,
          },
          body: JSON.stringify(enriched),
          signal: AbortSignal.timeout(8000),
        });

        if (res.ok) return;
        throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        if (attempt > WEBHOOK_RETRIES) {
          console.error(
            `[WEBHOOK ERROR] tenant=${payload.tenantId} event=${payload.event} fallo tras ${attempt} intentos: ${err.message}`
          );
          return;
        }
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  getStatus(tenantId) {
    const s = this.sessions.get(tenantId);
    if (!s) {
      return {
        tenantId,
        status: 'disconnected',
        phone: null,
        qrDataUrl: null,
        reconnectAttempts: 0,
      };
    }
    return {
      tenantId,
      status: s.status,
      phone: s.phone || null,
      qrDataUrl: s.qrDataUrl || null,
      reconnectAttempts: s.reconnectAttempts,
    };
  }

  listSessions() {
    return Array.from(this.sessions.keys()).map((id) => {
      const s = this.getStatus(id);
      return {
        tenantId: s.tenantId,
        status: s.status,
        phone: s.phone,
        reconnectAttempts: s.reconnectAttempts,
      };
    });
  }

  async startSession(tenantId, { forceRestart = false, resetAttempts = true } = {}) {
    const existing = this.sessions.get(tenantId);

    if (
      !forceRestart &&
      existing &&
      (existing.status === 'open' || existing.status === 'connecting' || existing.status === 'qr_ready')
    ) {
      return this.getStatus(tenantId);
    }

    if (existing?.reconnectTimer) {
      clearTimeout(existing.reconnectTimer);
      existing.reconnectTimer = null;
    }

    if (forceRestart && existing?.sock) {
      try {
        existing.sock.ev.removeAllListeners();
        existing.sock.end(undefined);
      } catch {
        // Ignorar errores al cerrar socket previo
      }
    }

    const sessionState = existing || {
      sock: null,
      status: 'connecting',
      phone: null,
      qrDataUrl: null,
      reconnectAttempts: 0,
      reconnectTimer: null,
      sentMessages: new Map(),
      msgRetryCounterCache: new TtlCacheStore(10 * 60 * 1000, 2000),
      userDevicesCache: new TtlCacheStore(5 * 60 * 1000, 1000),
    };
    if (!sessionState.sentMessages) {
      sessionState.sentMessages = new Map();
    }
    if (!sessionState.msgRetryCounterCache) {
      sessionState.msgRetryCounterCache = new TtlCacheStore(10 * 60 * 1000, 2000);
    }
    if (!sessionState.userDevicesCache) {
      sessionState.userDevicesCache = new TtlCacheStore(5 * 60 * 1000, 1000);
    }

    if (forceRestart && resetAttempts) {
      sessionState.reconnectAttempts = 0;
    }
    sessionState.status = 'connecting';
    this.sessions.set(tenantId, sessionState);

    const { state, saveCreds, clearAuth } = await useRedisAuthState(
      this.redis,
      tenantId
    );
    const version = await this.getWaVersion();

    const sock = this.createSocket({
      version,
      logger: waLogger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger),
      },
      browser: ['BarberiaSaaS', 'Chrome', '124.0.0'],
      syncFullHistory: false, // Critico para mantener baja la RAM
      fireInitQueries: false, // Evita timeout 408 en fetchProps al conectar
      markOnlineOnConnect: false, // No muestra "En linea" permanente al barbero
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 30_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000,
      retryRequestDelayMs: 500,
      msgRetryCounterCache: sessionState.msgRetryCounterCache,
      userDevicesCache: sessionState.userDevicesCache,
      getMessage: async (key) => {
        const msgId = key?.id;
        if (!msgId) return undefined;
        const cached = sessionState.sentMessages.get(msgId);
        if (cached) {
          console.log(`[RETRY GET_MSG] tenant=${tenantId} id=${msgId} hit=mem`);
          return proto.Message.fromObject(cached);
        }
        try {
          const raw = await this.redis.get(`wa:sent:${tenantId}:${msgId}`);
          if (raw) {
            console.log(`[RETRY GET_MSG] tenant=${tenantId} id=${msgId} hit=redis`);
            const parsed = JSON.parse(raw, BufferJSON.reviver);
            return proto.Message.fromObject(parsed);
          }
        } catch {
          // Ignorar errores de cache
        }
        console.warn(`[RETRY GET_MSG] tenant=${tenantId} id=${msgId} hit=miss`);
        return undefined;
      },
      shouldIgnoreJid: (jid) =>
        !jid ||
        jid.endsWith('@g.us') ||
        jid.endsWith('@newsletter') ||
        jid === 'status@broadcast',
    });

    sessionState.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    // Captura el mapeo bidireccional @lid <-> numero real cuando WhatsApp sincroniza contactos
    const saveLidMap = async (contacts = []) => {
      for (const c of contacts) {
        if (c?.lid && c?.id && c.id.endsWith('@s.whatsapp.net')) {
          const pn = c.id.replace('@s.whatsapp.net', '');
          await this.redis
            .set(`wa:lid:${tenantId}:${c.lid}`, pn, 'EX', 60 * 60 * 24 * 30)
            .catch(() => {});
          await this.redis
            .set(`wa:pn2lid:${tenantId}:${pn}`, c.lid, 'EX', 60 * 60 * 24 * 30)
            .catch(() => {});
        }
      }
    };
    sock.ev.on('contacts.upsert', saveLidMap);
    sock.ev.on('contacts.update', saveLidMap);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        sessionState.status = 'qr_ready';
        sessionState.qrDataUrl = await QRCode.toDataURL(qr);
        console.log(`[QR LISTO] Barberia "${tenantId}" esperando escaneo.`);
        await this.emitWebhook({
          event: 'qr.updated',
          tenantId,
          qrDataUrl: sessionState.qrDataUrl,
        });
      }

      if (connection === 'open') {
        sessionState.status = 'open';
        sessionState.qrDataUrl = null;
        sessionState.reconnectAttempts = 0;
        sessionState.phone = sock.user?.id?.split(':')[0] || null;

        await this.redis.sadd('wa:active_tenants', tenantId);
        console.log(`[CONECTADO] Barberia "${tenantId}" (${sessionState.phone})`);
        await this.emitWebhook({
          event: 'session.open',
          tenantId,
          phone: sessionState.phone,
        });
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut =
          statusCode === DisconnectReason.loggedOut || statusCode === 403;
        const isRestartRequired =
          statusCode === DisconnectReason.restartRequired;

        sessionState.qrDataUrl = null;

        if (isLoggedOut) {
          sessionState.status = 'logged_out';
          await clearAuth();
          this.sessions.delete(tenantId);
          console.warn(
            `[SESION CERRADA] Barberia "${tenantId}" cerro sesion desde el celular (codigo ${statusCode}).`
          );
          await this.emitWebhook({
            event: 'session.logged_out',
            tenantId,
            statusCode,
          });
          return;
        }

        if (isRestartRequired) {
          sessionState.status = 'reconnecting';
          sessionState.reconnectTimer = this.schedule(
            () => this.startSession(tenantId, { forceRestart: true, resetAttempts: false }).catch(
              (err) => console.error(`[RECONEXION ERROR] tenant=${tenantId}:`, err.message)
            ),
            1500
          );
          return;
        }

        await this.emitWebhook({
          event: 'session.closed',
          tenantId,
          statusCode,
        });

        if (sessionState.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          sessionState.reconnectAttempts += 1;
          const delayMs = Math.min(
            3000 * 2 ** (sessionState.reconnectAttempts - 1),
            60_000
          );
          sessionState.status = 'reconnecting';
          console.warn(
            `[RECONECTANDO] "${tenantId}" intento ${sessionState.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} en ${delayMs}ms (codigo ${statusCode})`
          );
          sessionState.reconnectTimer = this.schedule(
            () => this.startSession(tenantId, { forceRestart: true, resetAttempts: false }).catch(
              (err) => console.error(`[RECONEXION ERROR] tenant=${tenantId}:`, err.message)
            ),
            delayMs
          );
        } else {
          sessionState.status = 'error';
          console.error(
            `[CAIDO] "${tenantId}" supero limite de reconexiones (codigo ${statusCode}).`
          );
          await this.emitWebhook({
            event: 'session.error',
            tenantId,
            statusCode,
          });
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const remoteJid = msg.key.remoteJid;
        if (
          !remoteJid ||
          remoteJid.endsWith('@g.us') ||
          remoteJid.endsWith('@newsletter') ||
          remoteJid === 'status@broadcast'
        ) {
          continue;
        }

        const innerMsg =
          msg.message.ephemeralMessage?.message ||
          msg.message.viewOnceMessage?.message ||
          msg.message.viewOnceMessageV2?.message ||
          msg.message;

        const text =
          innerMsg.conversation ||
          innerMsg.extendedTextMessage?.text ||
          innerMsg.imageMessage?.caption ||
          innerMsg.buttonsResponseMessage?.selectedDisplayText ||
          innerMsg.listResponseMessage?.title ||
          '';

        if (!text.trim()) continue;

        // Soporte LID de WhatsApp: si remoteJid es @lid, prioriza remoteJidAlt o el mapeo en Redis
        const altJid = msg.key.remoteJidAlt;
        const preferredJid =
          remoteJid.endsWith('@lid') && altJid && altJid.endsWith('@s.whatsapp.net')
            ? altJid
            : remoteJid;
        let fromValue = preferredJid.endsWith('@s.whatsapp.net')
          ? preferredJid.replace('@s.whatsapp.net', '')
          : preferredJid;

        if (fromValue.endsWith('@lid')) {
          const mappedPhone = await this.redis
            .get(`wa:lid:${tenantId}:${fromValue}`)
            .catch(() => null);
          if (mappedPhone) {
            fromValue = mappedPhone;
          }
        } else if (remoteJid.endsWith('@lid') && /^\d+$/.test(fromValue)) {
          // WhatsApp entrego remoteJid (@lid) + remoteJidAlt (telefono): guardar mapeo inverso
          await this.redis
            .set(`wa:pn2lid:${tenantId}:${fromValue}`, remoteJid, 'EX', 60 * 60 * 24 * 30)
            .catch(() => {});
          await this.redis
            .set(`wa:lid:${tenantId}:${remoteJid}`, fromValue, 'EX', 60 * 60 * 24 * 30)
            .catch(() => {});
        }

        console.log(
          `[MSG IN] tenant=${tenantId} from=${fromValue} remoteJid=${remoteJid} text="${text.trim().slice(0, 60)}"`
        );

        await this.emitWebhook({
          event: 'message.received',
          tenantId,
          messageId: msg.key.id,
          from: fromValue,
          replyJid: remoteJid,
          pushName: msg.pushName || '',
          text: text.trim(),
          timestamp: Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000),
        });
      }
    });

    return this.getStatus(tenantId);
  }

  formatJid(phone) {
    if (String(phone).endsWith('@s.whatsapp.net') || String(phone).endsWith('@lid')) {
      return String(phone);
    }
    let clean = String(phone).replace(/\D/g, '');
    // Celular colombiano de 10 digitos (ej. 3001234567) -> 573001234567
    if (clean.length === 10 && clean.startsWith('3')) {
      clean = `57${clean}`;
    }
    return `${clean}@s.whatsapp.net`;
  }

  async checkNumber(tenantId, phone) {
    const s = this.sessions.get(tenantId);
    if (!s || s.status !== 'open' || !s.sock) {
      throw new Error(`La sesion de "${tenantId}" no esta conectada.`);
    }
    const jid = this.formatJid(phone);
    const [result] = await s.sock.onWhatsApp(jid);
    return {
      exists: Boolean(result?.exists),
      jid: result?.jid || null,
      phone: result?.jid ? result.jid.replace('@s.whatsapp.net', '') : null,
    };
  }

  async sendMessage(tenantId, to, { text, imageUrl, simulateTyping = true }) {
    const s = this.sessions.get(tenantId);
    if (!s || s.status !== 'open' || !s.sock) {
      throw new Error(`La sesion de "${tenantId}" no esta conectada.`);
    }

    let jid = this.formatJid(to);

    // Si el numero tiene un @lid verificado por WhatsApp, enviar al @lid evita
    // desincronizacion de sesiones Signal ("Esperando mensaje") en el celular
    if (jid.endsWith('@s.whatsapp.net')) {
      const pn = jid.replace('@s.whatsapp.net', '');
      const knownLid = await this.redis.get(`wa:pn2lid:${tenantId}:${pn}`).catch(() => null);
      if (knownLid && knownLid.endsWith('@lid')) {
        jid = knownLid;
      }
    }

    if (simulateTyping) {
      await s.sock.presenceSubscribe(jid).catch(() => {});
      await s.sock.sendPresenceUpdate('composing', jid).catch(() => {});
      const humanDelay = 900 + Math.floor(Math.random() * 900);
      await new Promise((r) => setTimeout(r, humanDelay));
      await s.sock.sendPresenceUpdate('paused', jid).catch(() => {});
    }

    const payload = imageUrl
      ? { image: { url: imageUrl }, caption: text || '' }
      : { text };

    const sent = await s.sock.sendMessage(jid, payload);

    // Guarda el mensaje enviado para responder retry receipts de WhatsApp
    // (evita "Esperando el mensaje. Esto puede demorar un poco.")
    if (sent?.key?.id && sent?.message) {
      const msgId = sent.key.id;
      if (s.sentMessages) {
        s.sentMessages.set(msgId, sent.message);
        if (s.sentMessages.size > 300) {
          const oldestKey = s.sentMessages.keys().next().value;
          s.sentMessages.delete(oldestKey);
        }
      }
      await this.redis
        .set(
          `wa:sent:${tenantId}:${msgId}`,
          JSON.stringify(sent.message, BufferJSON.replacer),
          'EX',
          86400
        )
        .catch(() => {});
    }

    return sent;
  }

  async deleteSession(tenantId) {
    const s = this.sessions.get(tenantId);
    if (s?.reconnectTimer) {
      clearTimeout(s.reconnectTimer);
      s.reconnectTimer = null;
    }
    if (s?.sock) {
      try {
        s.sock.ev.removeAllListeners();
        await s.sock.logout();
      } catch {
        try {
          s.sock.end(undefined);
        } catch {
          // Ignorar cierre forzado
        }
      }
    }
    const { clearAuth } = await useRedisAuthState(this.redis, tenantId);
    await clearAuth();
    this.sessions.delete(tenantId);
  }

  async restoreActiveSessions() {
    const tenants = await this.redis.smembers('wa:active_tenants');
    console.log(`[BOOT] Restaurando ${tenants.length} barberia(s) activas...`);
    for (const tenantId of tenants) {
      this.startSession(tenantId).catch((err) =>
        console.error(`[BOOT ERROR] tenant=${tenantId}:`, err.message)
      );
      // Arranque escalonado para no saturar CPU ni disparar alertas en WA
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
