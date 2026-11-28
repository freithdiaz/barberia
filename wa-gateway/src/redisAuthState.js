import { initAuthCreds, BufferJSON, proto } from '@whiskeysockets/baileys';

/**
 * Adaptador de estado de autenticacion de Baileys sobre Redis (DB 0).
 * Reemplaza useMultiFileAuthState para evitar corrupcion de llaves (Bad MAC)
 * y saturacion de archivos en entornos multi-tenant con multiples barberias.
 */
export async function useRedisAuthState(redis, tenantId) {
  const credsKey = `wa:auth:${tenantId}:creds`;
  const keysHash = `wa:auth:${tenantId}:keys`;

  const rawCreds = await redis.get(credsKey);
  const creds = rawCreds
    ? JSON.parse(rawCreds, BufferJSON.reviver)
    : initAuthCreds();

  const saveCreds = async () => {
    await redis.set(credsKey, JSON.stringify(creds, BufferJSON.replacer));
  };

  const clearAuth = async () => {
    await redis.del(credsKey, keysHash);
    await redis.srem('wa:active_tenants', tenantId);
  };

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          if (!ids || ids.length === 0) return data;

          const fields = ids.map((id) => `${type}-${id}`);
          const values = await redis.hmget(keysHash, ...fields);

          ids.forEach((id, idx) => {
            const raw = values[idx];
            if (!raw) return;
            let value = JSON.parse(raw, BufferJSON.reviver);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            data[id] = value;
          });
          return data;
        },
        set: async (data) => {
          const pipeline = redis.pipeline();
          let ops = 0;

          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const field = `${category}-${id}`;
              if (value) {
                pipeline.hset(
                  keysHash,
                  field,
                  JSON.stringify(value, BufferJSON.replacer)
                );
              } else {
                pipeline.hdel(keysHash, field);
              }
              ops += 1;
            }
          }

          if (ops > 0) {
            const results = await pipeline.exec();
            if (!results) throw new Error('Redis no ejecuto la escritura de llaves');
            const failed = results.find(([err]) => err);
            if (failed) throw failed[0];
          }
        },
      },
    },
    saveCreds,
    clearAuth,
  };
}
