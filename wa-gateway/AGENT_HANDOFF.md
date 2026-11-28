# AGENT HANDOFF — Barbería SaaS (Parte 1: `wa-gateway`)

Este documento sirve como fuente de verdad técnica para cualquier agente de IA o desarrollador que reciba este repositorio y construya las siguientes partes del proyecto **Barbería SaaS** (Backend FastAPI, Base de Datos, Workers y Frontend PWA).

---

## 1. Visión del Producto y Hoja de Ruta Modular

**Objetivo del proyecto:** Plataforma SaaS multi-tenant (Colombia, moneda COP) enfocada en barberías de barrio. Opera con un modelo comercial de **3 meses de prueba gratuita** y planes mensuales escalonados según tamaño/barberos (`Plan Silla`, `Plan Barrio`, `Plan Estudio`).

El sistema completo se construirá de forma incremental en **4 partes**:

| Parte | Módulo | Stack | Estado |
| :--- | :--- | :--- | :--- |
| **Parte 1** | `wa-gateway` (este ZIP) | Node.js 20 + Baileys + Express + Redis 7 | **Completado** |
| **Parte 2** | `backend-api` (Núcleo SaaS + Bot) | Python + FastAPI + MariaDB/PostgreSQL + JWT RBAC + WebSockets | Pendiente (Siguiente) |
| **Parte 3** | `worker` (Automatizaciones) | Python + ARQ/Celery sobre Redis DB 1 | Pendiente |
| **Parte 4** | `frontend-pwa` (App Cliente + Paneles) | React (Vite) + Tailwind CSS + `vite-plugin-pwa` | Pendiente |

### Alcance funcional que las Partes 2–4 deben cubrir (para mantener coherencia de contratos)
* **Roles RBAC:** `super_admin` (monitorea tráfico, MRR, ROI, fechas de prueba de 3 meses, botón suspender en mora y reiniciar socket WA), `owner` (dueño de barbería: branding/logo/color, equipo de barberos, catálogo, promos, afiche QR imprimible, comisiones, mapa de horas muertas), `barber` (agenda propia, botón "Modo Ocupado / En silla", bloqueos rápidos de almuerzo/festivos), y **Cliente final PWA** (`/b/{slug}`, barbero favorito, fila virtual en vivo, tarjeta de sellos).
* **Operación y automatizaciones en WhatsApp:** Agendamiento conversacional, aviso de modo ocupado, recordatorio/confirmación anti-plantones 2h antes, semáforo de no-shows, fila virtual (aviso 10 min antes de turno), reactivación automática a los 18 días sin visita, lista de espera en horas pico, encuesta post-corte conectada a Google Maps, difusiones de cambio de precios y promociones con colas lentas.

---

## 2. Responsabilidad de la Parte 1 (`wa-gateway`)

Este servicio es estrictamente un **puente tonto de transporte WhatsApp (WebSocket Gateway)**.

* **LO QUE SÍ HACE:**
  * Gestiona múltiples sockets simultáneos de WhatsApp Web aislados por `tenantId` (slug o ID de la barbería).
  * Persiste llaves criptográficas y credenciales en **Redis DB 0** (`src/redisAuthState.js`) para evitar corrupciones `Bad MAC`.
  * Desactiva `syncFullHistory` e ignora grupos (`@g.us`), canales (`@newsletter`) y estados (`status@broadcast`) para mantener bajo el consumo de RAM (~120–250 MB).
  * Maneja reconexión automática con *backoff* exponencial (hasta 5 intentos) y limpia credenciales si el barbero cierra sesión (`loggedOut` / 401 / 403).
  * Auto-restaura sesiones activas al arrancar el contenedor de forma escalonada (cada 2 segundos).
  * Simula presencia humana (`composing` durante 0.9–1.8s) antes de enviar mensajes salientes.
  * Normaliza números celulares colombianos de 10 dígitos (`3XXXXXXXXX` → `573XXXXXXXXX@s.whatsapp.net`).
  * Reenvía eventos entrantes vía HTTP POST (`WEBHOOK_URL`) con reintentos básicos.

* **LO QUE NO DEBE HACER:**
  * **NO** agregar lógica de citas, menús de bot, consultas SQL ni estados conversacionales aquí. Toda la máquina de estados del bot y las reglas de negocio deben vivir en **Parte 2 (FastAPI)**.
  * **NO** ejecutar bucles de difusión masiva dentro de este servicio. Los envíos masivos deben orquestarse en **Parte 3 (Worker)** llamando a `POST /sessions/:tenantId/send` con pausas de 10–20 segundos y variación de texto (*spintax*).

---

## 3. Infraestructura, Red Docker y Uso de Redis

### Red Docker compartida
El archivo `docker-compose.yml` crea la red puente nombrada **`barberia_net`**.
Cuando se agreguen `backend`, `mariadb` y `worker` en la Parte 2:
* Conectarlos a la misma red `barberia_net` (como red externa o integrando los servicios en un `docker-compose.yml` raíz).
* **Hostname interno de este servicio:** `http://wa-gateway:3001`
* **Seguridad:** El puerto `3001` está atado únicamente a `127.0.0.1:3001` en el host. Nunca exponer `wa-gateway` directamente a internet detrás de Nginx/Caddy; todo el tráfico externo entra por FastAPI/PWA.
* **Compatibilidad VPS:** Todas las imágenes (`node:20-alpine`, `redis:7-alpine`) son multi-arquitectura (`linux/arm64` para Oracle Cloud Ampere A1 y `linux/amd64` para PC/VPS x86).

### Particionado estricto de Redis (MUY IMPORTANTE)
* **Redis DB 0 (`redis://redis:6379/0`):** **RESERVADA EXCLUSIVAMENTE para `wa-gateway`**.
  * Claves usadas:
    * `wa:auth:{tenantId}:creds` (String JSON serializado con `BufferJSON`)
    * `wa:auth:{tenantId}:keys` (Hash de llaves Signal)
    * `wa:active_tenants` (Set de `tenantId` que deben reconectarse al reiniciar el contenedor)
  * **REGLA:** El backend/worker **NUNCA** debe ejecutar `FLUSHALL`, `FLUSHDB` sobre DB 0, ni modificar las claves `wa:*`.
* **Redis DB 1 (`redis://redis:6379/1`):** Recomendada para **Parte 2 y Parte 3** (estado temporal del menú conversacional del bot con TTL, deduplicación de `messageId`, caché de disponibilidad y colas de ARQ/Celery).

---

## 4. Contrato API REST (FastAPI → `wa-gateway`)

Todas las rutas (excepto `GET /health`) requieren autenticación vía header:
```http
x-api-key: <INTERNAL_API_KEY>
```
Regla de formato para `:tenantId`: `^[a-zA-Z0-9_-]{2,64}$` (se recomienda usar el `slug` único de la barbería, ej. `el-padrino`, o su UUID sin caracteres especiales).

### 4.1 `GET /health` (sin auth)
Verifica estado del proceso, RAM y conexión con Redis.
```json
{
  "ok": true,
  "service": "barberia-wa-gateway",
  "redis": "up",
  "memoryMB": 98,
  "activeSessions": 3,
  "uptimeSeconds": 1420
}
```

### 4.2 `GET /sessions`
Lista el estado resumido de todas las sesiones cargadas en memoria (útil para el panel Super Admin).
```json
{
  "sessions": [
    { "tenantId": "el-padrino", "status": "open", "phone": "573001234567", "reconnectAttempts": 0 }
  ]
}
```

### 4.3 `POST /sessions/:tenantId/start`
Inicia el socket de la barbería. Si no hay credenciales previas en Redis, disparará el webhook `qr.updated` y pondrá `qrDataUrl` disponible en `/status`.
```json
{
  "tenantId": "el-padrino",
  "status": "connecting",
  "phone": null,
  "qrDataUrl": null,
  "reconnectAttempts": 0
}
```

### 4.4 `POST /sessions/:tenantId/restart`
Fuerza cierre y reconexión limpia del socket manteniendo credenciales en Redis (botón **"Reiniciar socket"** del Super Admin).

### 4.5 `GET /sessions/:tenantId/status`
Consulta estado actual y último QR en formato Data URL (`data:image/png;base64,...`) para renderizarlo directamente en `<img src="..." />` dentro del panel del dueño de la barbería.
* Valores posibles de `status`: `disconnected` | `connecting` | `qr_ready` | `open` | `reconnecting` | `logged_out` | `error`.

### 4.6 `GET /sessions/:tenantId/qr-view?key=<INTERNAL_API_KEY>`
Página HTML auxiliar de desarrollo para escanear el QR sin necesidad de frontend.

### 4.7 `GET /sessions/:tenantId/check-number/:phone`
Verifica si un número existe en WhatsApp antes de agendar o enviar recordatorios.
```json
{
  "exists": true,
  "jid": "573001234567@s.whatsapp.net",
  "phone": "573001234567"
}
```

### 4.8 `POST /sessions/:tenantId/send`
Envía texto o imagen con caption a un cliente.
* **Request Body:**
```json
{
  "to": "3001234567",
  "text": "Hola Carlos, te recordamos tu cita hoy a las 4:00 PM.",
  "imageUrl": null,
  "simulateTyping": true
}
```
* **Response (200 OK):**
```json
{
  "ok": true,
  "messageId": "BAE594145F4C59B4"
}
```

### 4.9 `DELETE /sessions/:tenantId`
Cierra sesión en WhatsApp (`logout`) y elimina credenciales de Redis. Usar cuando el barbero quiera desvincular su teléfono o cuando el Super Admin suspenda definitivamente un tenant.

---

## 5. Contrato de Webhooks (`wa-gateway` → FastAPI)

Al configurar `WEBHOOK_URL=http://backend:8000/internal/wa-webhook` en `.env`, el gateway hará `POST` con header `x-api-key: <INTERNAL_API_KEY>` y cuerpo JSON. **FastAPI debe responder `200 OK` rápido** (idealmente encolando procesamiento pesado o usando `BackgroundTasks`).

### 5.1 Mensaje entrante (`message.received`)
```json
{
  "event": "message.received",
  "tenantId": "el-padrino",
  "messageId": "3EB0C767D097B7C7C030",
  "from": "573001234567",
  "pushName": "Carlos Perez",
  "text": "Hola quiero agendar corte para hoy",
  "timestamp": 1795305600,
  "emittedAt": "2026-11-22T23:55:00.000Z"
}
```

### 5.2 Actualización de QR (`qr.updated`)
```json
{
  "event": "qr.updated",
  "tenantId": "el-padrino",
  "qrDataUrl": "data:image/png;base64,iVBORw0KGgo...",
  "emittedAt": "2026-11-22T23:55:00.000Z"
}
```

### 5.3 Sesión conectada (`session.open`)
```json
{
  "event": "session.open",
  "tenantId": "el-padrino",
  "phone": "573112223344",
  "emittedAt": "2026-11-22T23:55:00.000Z"
}
```

### 5.4 Desconexiones (`session.closed` / `session.logged_out` / `session.error`)
```json
{
  "event": "session.logged_out",
  "tenantId": "el-padrino",
  "statusCode": 401,
  "emittedAt": "2026-11-22T23:55:00.000Z"
}
```
* `session.closed`: caída temporal, el gateway intentará reconectar solo.
* `session.logged_out`: el barbero desvinculó el dispositivo; actualizar estado del tenant en BD y notificarle en el panel que escanee de nuevo.
* `session.error`: agotó los 5 reintentos; disparar alerta al panel `super_admin`.

---

## 6. Guía de Integración para el Agente de la Parte 2 (FastAPI)

Al construir `backend-api` en la siguiente fase, seguir estas 4 reglas de arquitectura:

1. **Usar Patrón Adaptador (`app/services/whatsapp_adapter.py`):**
   * Crear una interfaz abstracta `WhatsAppProvider` con implementación por defecto `BaileysGatewayProvider` usando `httpx.AsyncClient` apuntando a `WA_GATEWAY_URL=http://wa-gateway:3001` con header `x-api-key`.
   * Esto permite en el futuro activar un `MetaCloudProvider` por `tenant_id` (para barberías grandes) sin modificar la lógica del bot ni de la agenda.
2. **Idempotencia en `/internal/wa-webhook`:**
   * Validar `x-api-key`.
   * Para `message.received`, verificar `messageId` en Redis DB 1 (`SET wa:dedup:{messageId} 1 NX EX 86400`). Si ya existe, retornar `200 OK` sin procesar de nuevo para evitar respuestas duplicadas.
3. **Verificación de estado del Tenant (Prueba de 3 meses / Mora):**
   * Antes de responder a un `message.received` o enviar recordatorios, validar en BD que el tenant tenga `status in ('trial', 'active')` y `trial_ends_at >= now()` (si es trial). Si está `suspended`, ignorar el bot sin desconectar necesariamente el número.
4. **Conectar el `.env` de Parte 1:**
   * En cuanto el endpoint `POST /internal/wa-webhook` exista en FastAPI, actualizar `WEBHOOK_URL=http://backend:8000/internal/wa-webhook` en `wa-gateway/.env` y recrear el contenedor (`docker compose up -d`).
