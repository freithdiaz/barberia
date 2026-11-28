# AGENT HANDOFF — Barbería SaaS (Parte 3: `worker`)

Este documento detalla el servicio de automatizaciones en segundo plano construido en la **Parte 3**, integrado con **Parte 1 (`wa-gateway`)** y **Parte 2 (`backend-api`)** en el `docker-compose.yml` raíz.

---

## 1. Estado del Proyecto

| Parte | Carpeta | Stack | Estado |
| :--- | :--- | :--- | :--- |
| **Parte 1** | `wa-gateway/` | Node.js 20 + Baileys + Redis DB 0 | **Completado e integrado** |
| **Parte 2** | `backend-api/` | Python 3.12 + FastAPI + MariaDB 11.4 + Redis DB 1 | **Completado e integrado** |
| **Parte 3** | `worker/` | Python 3.12 + Asyncio + SQLAlchemy Async + Redis DB 1 | **Completado e integrado** |
| **Parte 4** | `frontend-pwa/` | React (Vite) + Tailwind CSS + `vite-plugin-pwa` | Pendiente (Siguiente) |

---

## 2. Automatizaciones Activas en `worker/`

Todas las tareas se ejecutan de forma concurrente en un proceso liviano (~70 MB RAM, límite 256 MB en Docker) usando **MariaDB** y **Redis DB 1** (nunca toca DB 0 de Baileys):

1. **Consumidor de difusiones (`app/jobs/broadcasts.py`):**
   * Escucha con `BLPOP` la cola `worker:queue:broadcasts` alimentada por `POST /api/owner/broadcast/enqueue` y por la tarea de reactivación.
   * Verifica que el tenant esté operativo (`active` o `trial` vigente) y con `wa_status='open'`.
   * Aplica **pausa humana aleatoria de 10 a 20 segundos** entre mensajes y **spintax** (`{Hola|Qué más}`).
   * Protege la línea WhatsApp con límite diario por barbería (`worker:ratelimit:{tenant_slug}:{YYYY-MM-DD}`, 120/día por defecto).
2. **Recordatorios anti-plantones (`app/jobs/reminders.py` — cada 5 min):**
   * Busca citas `pending`/`confirmed` con `reminder_sent = 0` programadas entre `now + 1h40m` y `now + 2h20m`.
   * Envía recordatorio pidiendo responder **`CONFIRMO`** (que el bot de Parte 2 ya procesa automáticamente) y marca `reminder_sent = 1`.
3. **Encuesta post-corte + Google Maps + Sellos (`app/jobs/surveys.py` — cada 15 min):**
   * Busca citas `completed` con `survey_sent = 0` cuya transacción en caja ocurrió entre 45 min y 4 horas atrás.
   * Envía progreso de tarjeta de fidelidad y enlace directo a `tenants.google_maps_url` si está configurado. Marca `survey_sent = 1`.
4. **Reactivación automática "Ya toca retoque" (`app/jobs/reactivation.py` — cada 1 hora, entre 9 AM y 7 PM):**
   * Detecta clientes con `last_visit_at <= now - 18 días` sin citas futuras.
   * Deduplica con `worker:reactivated:{tenant_id}:{customer_id}` (TTL 25 días) y encola en `worker:queue:broadcasts` para salir con pacing anti-bloqueo.
5. **Control de prueba gratuita de 90 días (`app/jobs/trials.py` — cada 6 horas):**
   * Envía resumen de impacto (citas y GMV en COP) al dueño cuando faltan `<= 7 días` de prueba (`worker:trial_warn7:{tenant_id}`).
   * Cambia a `status = 'suspended'` tras superar los 5 días de gracia posteriores a `trial_ends_at`.
6. **Heartbeat (`worker:heartbeat` en Redis DB 1):**
   * Actualiza un timestamp UTC cada 30s (TTL 90s) para monitoreo del sistema.

---

## 3. Cómo probar la Parte 3

1. Reconstruir y levantar el nuevo contenedor `worker`:
   ```bash
   docker compose up -d --build worker
   docker compose logs -f worker
   ```
2. **Probar una difusión anti-bloqueo:**
   * Desde Swagger (`http://localhost:8000/docs`), autentícate como `owner` y llama `POST /api/owner/broadcast/enqueue` con un mensaje como:
     `"{Hola|Qué más} {nombre}! Hoy tenemos 20% OFF en combo corte + barba."`
   * Observa en `docker compose logs -f worker` cómo procesa la cola con pausas aleatorias de 10–20s y envía el WhatsApp real.
