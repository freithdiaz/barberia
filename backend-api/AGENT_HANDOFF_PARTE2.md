# AGENT HANDOFF — Barbería SaaS (Parte 2: `backend-api`)

Este documento describe el núcleo backend construido en la **Parte 2** e integrado con la **Parte 1 (`wa-gateway`)**, dejando definidos los contratos exactos para la **Parte 3 (Worker de Automatizaciones)** y la **Parte 4 (Frontend PWA)**.

---

## 1. Estado del Proyecto

| Parte | Carpeta | Stack | Estado |
| :--- | :--- | :--- | :--- |
| **Parte 1** | `wa-gateway/` | Node.js 20 + Baileys + Redis DB 0 | **Completado e integrado** |
| **Parte 2** | `backend-api/` | Python 3.12 + FastAPI + SQLAlchemy Async + MariaDB 11.4 + Redis DB 1 | **Completado** |
| **Parte 3** | `worker/` | Python + ARQ / Cron sobre Redis DB 1 + MariaDB | Pendiente |
| **Parte 4** | `frontend-pwa/` | React (Vite) + Tailwind CSS + `vite-plugin-pwa` | Pendiente |

---

## 2. Arquitectura y Reglas Críticas

* **Orquestación unificada:** El `docker-compose.yml` en la raíz levanta `mariadb`, `redis`, `wa-gateway` y `backend` sobre la red `barberia_net`.
* **Separación estricta de Redis:**
  * **DB 0 (`redis://redis:6379/0`):** Exclusiva de `wa-gateway` (credenciales Signal de Baileys). **NO TOCAR**.
  * **DB 1 (`redis://redis:6379/1`):** Usada por `backend-api` y `worker`:
    * `wa:dedup:{messageId}` — Deduplicación de webhooks (TTL 24h).
    * `wa:bot:state:{tenantSlug}:{phone}` — Estado conversacional del bot (TTL 20m).
    * `worker:queue:broadcasts` — Lista Redis donde `POST /api/owner/broadcast/enqueue` encola mensajes masivos para que Parte 3 los envíe con pausas anti-bloqueo (10–20s).
* **Adaptador WhatsApp:** `app/services/whatsapp_adapter.py` implementa `WhatsAppProvider` -> `BaileysGatewayProvider` comunicándose con `http://wa-gateway:3001` vía `x-api-key`.
* **Webhook entrante:** `POST /internal/wa-webhook` valida `x-api-key`, deduplica por `messageId`, verifica si el tenant está operativo (`trial` vigente o `active`), sincroniza `tenants.wa_status` y ejecuta `app/services/bot_engine.py` en segundo plano.

---

## 3. Mapa de Endpoints REST y WebSocket (para Parte 4 PWA)

Documentación interactiva automática en: `http://localhost:8000/docs`

### Auth
* `POST /api/auth/login` → devuelve `{ access_token, user }` (JWT Bearer).
* `GET /api/auth/me` → perfil del usuario autenticado.

### Super Admin (`role == "super_admin"`)
* `GET /api/saas/overview` → MRR, GMV en COP, tenants por estado, visitas y citas Web vs WhatsApp.
* `GET /api/saas/tenants` / `POST /api/saas/tenants` → crea barbería con 90 días de prueba, usuario `owner` y 3 servicios iniciales.
* `PATCH /api/saas/tenants/{tenant_id}` → cambia `status` (`trial` | `active` | `suspended`), `plan` o `trial_ends_at`.
* `GET /api/saas/wa/sessions` / `POST /api/saas/wa/sessions/{tenant_slug}/restart`.

### Dueño de Barbería (`role == "owner"`)
* `GET /api/owner/shop` / `PATCH /api/owner/shop/branding` (logo, color acento, dirección, Google Maps, meta de sellos).
* `GET /api/owner/barbers` / `POST /api/owner/barbers` (crea barberos con `% comisión`).
* `GET/POST/PATCH /api/owner/services`, `GET/POST /api/owner/products`, `GET/POST /api/owner/promotions`.
* `POST /api/owner/broadcast/enqueue` → encola difusión en `worker:queue:broadcasts`.
* `GET /api/owner/reports/commissions` → liquidación automática barbero vs casa.
* `GET /api/owner/reports/dead-hours` → mapa de calor por día/hora.
* `GET /api/owner/qr-poster` → descarga imagen PNG del QR apuntando a `/b/{slug}`.
* `POST /api/owner/whatsapp/connect`, `GET /api/owner/whatsapp/status` (retorna `qrDataUrl`), `DELETE /api/owner/whatsapp/disconnect`.

### Barbero (`role in ("barber", "owner")`)
* `GET /api/barber/agenda?target_date=YYYY-MM-DD&all_shop=false`.
* `PATCH /api/barber/busy` → activa/desactiva "Modo Ocupado (En silla)" y emite evento WebSocket.
* `POST /api/barber/blocks` → bloqueos rápidos (almuerzo/diligencia).
* `POST /api/barber/appointments/{id}/complete` → cierra cita, suma productos Mini POS, congela comisión, suma sello de fidelidad y actualiza ficha técnica *"El mismo de siempre"*.
* `POST /api/barber/appointments/{id}/no-show` → marca plantón y sube `customer.no_show_count`.

### Público PWA (`/b/{slug}`) y WebSocket en vivo
* `GET /api/public/{slug}` → datos de branding, barberos en vivo, catálogo, promos y fila virtual (registra `pageview`).
* `GET /api/public/{slug}/slots?barber_id=&target_date=YYYY-MM-DD&service_id=`.
* `POST /api/public/{slug}/bookings` → crea cita y envía confirmación automática por WhatsApp si la sesión está `open`.
* `POST /api/public/{slug}/queue/join` → toma turno en la fila virtual y notifica por WhatsApp + WebSocket.
* `GET /api/public/{slug}/loyalty/{phone}` → consulta sellos y barbero favorito.
* `WS /ws/{slug}` → eventos en tiempo real: `barber.busy_changed`, `queue.updated`, `appointment.created`, `appointment.completed`.

---

## 4. Guía para el Agente de la Parte 3 (Worker)

El Worker debe conectarse a la misma instancia de **MariaDB** y **Redis DB 1**, e importar/llamar a `wa-gateway` (`POST http://wa-gateway:3001/sessions/{tenant_slug}/send`) para:
1. **Consumidor de `worker:queue:broadcasts`:** Extraer trabajos con `BLPOP` enviando 1 mensaje cada 10–20 segundos aleatorios.
2. **Recordatorio anti-plantones (cada 5 min):** Consultar `appointments` con `status='confirmed'`, `reminder_sent=False` y `scheduled_at` entre `now + 1h55m` y `now + 2h05m`, enviar mensaje pidiendo responder `CONFIRMO` y marcar `reminder_sent=True`.
3. **Encuesta post-corte (cada 15 min):** Consultar `appointments` con `status='completed'`, `survey_sent=False` y finalizadas hace ~1 hora; enviar enlace a `tenant.google_maps_url` y marcar `survey_sent=True`.
4. **Reactivación 18 días (1 vez al día):** Consultar `customers` con `last_visit_at <= now - 18 days` y enviar invitación automática de retoque.
