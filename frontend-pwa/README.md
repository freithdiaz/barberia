# Barbería SaaS — Parte 4 (`frontend-pwa`)

Aplicación web progresiva (**PWA**, móvil-primero) construida con **React 18 + Vite + Tailwind CSS + `vite-plugin-pwa`** y servida con **Nginx** actuando como reverse proxy hacia `backend:8000` (`/api/*` y `/ws/*`).

## Rutas Disponibles

* `/` — Pantalla de inicio para entrar por código (`slug`) de barbería o ir al login del equipo.
* `/b/:slug` — **App Pública de cada barbería** (branding dinámico, fila virtual en vivo vía WebSocket, reserva en 4 pasos, promociones y tarjeta de sellos).
* `/login` — Inicio de sesión unificado con redirección automática según rol.
* `/barber` — **Panel de Barbero** (switch *Modo Ocupado / En Silla*, agenda diaria, ficha técnica *"El mismo de siempre"*, cobro Mini POS, *No-show* y bloqueos rápidos).
* `/owner` — **Panel de Dueño** (liquidación de comisiones, mapa de calor de horas muertas, conexión/QR de WhatsApp en vivo, descarga de QR imprimible, equipo/catálogo, difusiones masivas y branding).
* `/saas` — **Torre de Control Super Admin** (MRR, GMV, tráfico Web vs WhatsApp, creación de barberías con 90 días de prueba, suspensión/activación y monitor de `wa-gateway`).

## Levantar con Docker Compose (recomendado)

Desde la raíz del proyecto:
```bash
docker compose up -d --build frontend
```
Abre en el navegador: **`http://localhost:5173`**

## Desarrollo local en caliente (opcional)

```bash
cd frontend-pwa
npm install
npm run dev
```
El proxy de Vite reenvía automáticamente `/api` y `/ws` a `http://localhost:8000`.
