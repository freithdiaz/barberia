# Barbería SaaS — Parte 1: `wa-gateway` (Baileys + Redis)

Microservicio multi-tenant ligero para conectar múltiples barberías a WhatsApp Web usando `@whiskeysockets/baileys` con persistencia de credenciales en Redis. Diseñado para correr localmente en pruebas y desplegarse sin cambios en un VPS Linux (incluyendo Oracle Cloud Free Tier ARM64/AMD64).

> **Para otros agentes de IA o desarrolladores que integren las siguientes partes:** lee primero [`AGENT_HANDOFF.md`](./AGENT_HANDOFF.md). Allí están todos los contratos REST, payloads de Webhook, arquitectura general del SaaS y reglas de integración.

## Arranque rápido

1. Copia o edita `.env` (ya incluye una clave de prueba local).
2. Levanta Redis y el gateway:
   ```bash
   docker compose up -d --build
   docker compose logs -f wa-gateway
   ```
3. Verifica salud del servicio:
   ```bash
   curl http://localhost:3001/health
   ```

## Probar con una barbería de ejemplo (`barberia-padrino`)

1. **Iniciar sesión:**
   ```bash
   curl -X POST http://localhost:3001/sessions/barberia-padrino/start \
     -H "x-api-key: barberia_super_secreta_2026"
   ```
2. **Escanear QR desde el navegador:**
   Abre `http://localhost:3001/sessions/barberia-padrino/qr-view?key=barberia_super_secreta_2026` y escanea con WhatsApp (**Dispositivos vinculados**).
3. **Enviar mensaje de prueba:**
   ```bash
   curl -X POST http://localhost:3001/sessions/barberia-padrino/send \
     -H "Content-Type: application/json" \
     -H "x-api-key: barberia_super_secreta_2026" \
     -d '{"to": "3001234567", "text": "¡Hola! Prueba exitosa desde wa-gateway de Barbería SaaS."}'
   ```
4. **Ver mensajes entrantes:**
   Mientras `WEBHOOK_URL` esté vacío en `.env`, todo mensaje que llegue al número vinculado se imprimirá en `docker compose logs -f wa-gateway` como `[WEBHOOK LOCAL]`.

## Pruebas automatizadas

Con los contenedores iniciados, ejecuta:

```bash
docker compose exec wa-gateway npm test
```

Las pruebas cubren la normalización de números e identificadores `@lid`, la
protección contra sesiones duplicadas con QR, los errores de escritura de
Redis y el límite de cinco reintentos simulados. No sustituyen una prueba real
de envío y recepción ni una prueba prolongada de estabilidad.

El campo `from` de `message.received` puede ser un número telefónico o un
identificador de WhatsApp terminado en `@lid`; consérvalo sin modificar para
responder al remitente. No debe asumirse que un `@lid` sea un teléfono.

## Diagnóstico de inicialización

Baileys puede registrar `unexpected error in 'init queries'` con un timeout en
`fetchProps` incluso si la sesión aparece conectada. La conexión `open` y
`/health` no demuestran por sí solos que todas las consultas o los mensajes
funcionen: comprueba también envío y recepción. No se ha confirmado la causa
del timeout ni se desactivaron las consultas para ocultarlo. Existe un
[reporte upstream relacionado con `props`](https://github.com/WhiskeySockets/Baileys/issues/2477),
aunque describe un error 400 y no necesariamente el mismo problema.
