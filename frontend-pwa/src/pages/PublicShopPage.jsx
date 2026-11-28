import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  MapPin,
  Radio,
  Scissors,
  Users,
} from 'lucide-react';
import { apiRequest, buildWsUrl, formatCOP, todayISO } from '../lib/api';

export default function PublicShopPage() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('book'); // book | queue | loyalty
  const [wsLive, setWsLive] = useState(false);

  // Estado reserva
  const [selectedService, setSelectedService] = useState(null);
  const [selectedBarber, setSelectedBarber] = useState(null);
  const [targetDate, setTargetDate] = useState(todayISO());
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [favBarber, setFavBarber] = useState(true);
  const [bookingResult, setBookingResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Estado fila virtual
  const [queueBarber, setQueueBarber] = useState('');
  const [queueService, setQueueService] = useState('');
  const [queueResult, setQueueResult] = useState(null);

  // Estado tarjeta de sellos
  const [loyaltyPhone, setLoyaltyPhone] = useState('');
  const [loyaltyData, setLoyaltyData] = useState(null);

  const wsRef = useRef(null);

  const loadShop = async () => {
    try {
      setLoading(true);
      const res = await apiRequest(`/api/public/${slug}`, { auth: false });
      setData(res);
      if (res.services?.length && !selectedService) setSelectedService(res.services[0].id);
      if (res.barbers?.length && !selectedBarber) setSelectedBarber(res.barbers[0].id);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShop();
  }, [slug]);

  // WebSocket en vivo por barberia
  useEffect(() => {
    if (!slug) return;
    let alive = true;
    const connect = () => {
      const ws = new WebSocket(buildWsUrl(slug));
      wsRef.current = ws;
      ws.onopen = () => {
        if (alive) setWsLive(true);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.event === 'queue.updated') {
            setData((prev) =>
              prev ? { ...prev, live_queue: msg.data } : prev
            );
          } else if (msg.event === 'barber.busy_changed') {
            setData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                barbers: prev.barbers.map((b) =>
                  b.id === msg.data.barber_id
                    ? { ...b, is_busy: msg.data.is_busy, busy_message: msg.data.busy_message }
                    : b
                ),
              };
            });
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (alive) setWsLive(false);
      };
    };
    connect();
    const pingTimer = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send('ping');
      }
    }, 25000);
    return () => {
      alive = false;
      clearInterval(pingTimer);
      wsRef.current?.close();
    };
  }, [slug]);

  // Cargar franjas libres al cambiar barbero/fecha/servicio
  useEffect(() => {
    if (!selectedBarber || !targetDate || !slug) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedSlot('');
    const qs = new URLSearchParams({
      barber_id: String(selectedBarber),
      target_date: targetDate,
      ...(selectedService ? { service_id: String(selectedService) } : {}),
    });
    apiRequest(`/api/public/${slug}/slots?${qs.toString()}`, { auth: false })
      .then((res) => {
        if (!cancelled) setSlots(res.slots || []);
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, selectedBarber, targetDate, selectedService]);

  const handleBook = async (e) => {
    e.preventDefault();
    if (!selectedService || !selectedBarber || !selectedSlot) return;
    setSubmitting(true);
    setError('');
    try {
      const scheduledAt = `${targetDate}T${selectedSlot}:00`;
      const res = await apiRequest(`/api/public/${slug}/bookings`, {
        method: 'POST',
        auth: false,
        body: {
          barber_id: Number(selectedBarber),
          service_id: Number(selectedService),
          scheduled_at: scheduledAt,
          customer_name: custName,
          customer_phone: custPhone,
          set_favorite_barber: favBarber,
        },
      });
      setBookingResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinQueue = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest(`/api/public/${slug}/queue/join`, {
        method: 'POST',
        auth: false,
        body: {
          barber_id: queueBarber ? Number(queueBarber) : null,
          service_id: queueService ? Number(queueService) : null,
          customer_name: custName,
          customer_phone: custPhone,
        },
      });
      setQueueResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckLoyalty = async (e) => {
    e.preventDefault();
    if (!loyaltyPhone.trim()) return;
    try {
      const res = await apiRequest(
        `/api/public/${slug}/loyalty/${encodeURIComponent(loyaltyPhone.trim())}`,
        { auth: false }
      );
      setLoyaltyData(res);
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        Cargando barbería...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-6 text-center">
        <Scissors className="mb-3 h-10 w-10 text-amber-500" />
        <h2 className="text-lg font-bold text-zinc-100">Barbería no disponible</h2>
        <p className="mt-1 text-sm text-zinc-400">{error || 'Verifica el enlace ingresado.'}</p>
      </div>
    );
  }

  const { shop, barbers, services, promotions, live_queue } = data;
  const accent = shop.accent_color || '#f59e0b';

  return (
    <div className="min-h-screen bg-zinc-950 pb-12 text-zinc-100">
      {/* Cabecera de la barberia */}
      <div className="border-b border-zinc-800 bg-gradient-to-b from-zinc-900 to-zinc-950 px-4 pb-5 pt-6">
        <div className="mx-auto max-w-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 ring-1 ring-zinc-800">
                <Radio className={`h-3 w-3 ${wsLive ? 'text-emerald-400' : 'text-zinc-500'}`} />
                {wsLive ? 'En vivo' : 'Conectando...'}
              </div>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight">{shop.name}</h1>
              {shop.address && (
                <p className="mt-1 flex items-center gap-1 text-xs text-zinc-400">
                  <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
                  {shop.address}
                </p>
              )}
            </div>
            {shop.google_maps_url && (
              <a
                href={shop.google_maps_url}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-500/50"
              >
                Cómo llegar
              </a>
            )}
          </div>

          {/* Banner de fila virtual en vivo */}
          <div className="mt-4 flex items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-900/80 px-4 py-3">
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-950 font-bold"
                style={{ backgroundColor: accent }}
              >
                <Users className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-zinc-400">Fila virtual ahora</p>
                <p className="text-sm font-bold">
                  {live_queue.waiting_count} esperando · ~{live_queue.estimated_wait_min} min
                </p>
              </div>
            </div>
            <button
              onClick={() => setTab('queue')}
              className="rounded-lg px-3 py-1.5 text-xs font-bold text-zinc-950"
              style={{ backgroundColor: accent }}
            >
              Tomar turno
            </button>
          </div>

          {/* Tabs mobile-first */}
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-zinc-900 p-1">
            {[
              { id: 'book', label: 'Reservar', icon: Calendar },
              { id: 'queue', label: 'Fila Virtual', icon: Clock },
              { id: 'loyalty', label: 'Promos / Puntos', icon: Award },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  setError('');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  tab === id ? 'bg-zinc-800 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Contenido principal */}
      <main className="mx-auto mt-5 max-w-lg px-4">
        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* TAB 1: RESERVAR */}
        {tab === 'book' && (
          bookingResult ? (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
              <h2 className="mt-3 text-xl font-bold text-white">¡Cita confirmada!</h2>
              <p className="mt-1 text-sm text-zinc-300">
                {bookingResult.service_name} con <strong>{bookingResult.barber_name}</strong>
              </p>
              <p className="mt-2 text-base font-bold text-amber-400">
                {new Date(bookingResult.scheduled_at).toLocaleString('es-CO', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
              <p className="mt-2 text-xs text-zinc-400">
                Valor: {formatCOP(bookingResult.price_cop)} · Sellos acumulados:{' '}
                {bookingResult.loyalty_stamps}/{bookingResult.loyalty_target_cuts}
              </p>
              <button
                onClick={() => setBookingResult(null)}
                className="mt-5 w-full rounded-xl bg-zinc-900 py-3 text-sm font-semibold text-zinc-100 ring-1 ring-zinc-700"
              >
                Agendar otra cita
              </button>
            </div>
          ) : (
            <form onSubmit={handleBook} className="space-y-5">
              {/* 1. Servicios */}
              <section>
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                  1. Elige tu servicio
                </h2>
                <div className="space-y-2">
                  {services.map((s) => {
                    const active = selectedService === s.id;
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => setSelectedService(s.id)}
                        className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left transition ${
                          active
                            ? 'border-amber-500 bg-amber-500/10'
                            : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm">{s.name}</span>
                            {s.is_combo && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
                                COMBO
                              </span>
                            )}
                          </div>
                          {s.description && (
                            <p className="mt-0.5 text-xs text-zinc-400">{s.description}</p>
                          )}
                          <p className="mt-0.5 text-[11px] text-zinc-500">{s.duration_min} min</p>
                        </div>
                        <span className="text-sm font-bold text-amber-400">
                          {formatCOP(s.price_cop)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. Barbero */}
              <section>
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                  2. Elige tu barbero
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  {barbers.map((b) => {
                    const active = selectedBarber === b.id;
                    return (
                      <button
                        type="button"
                        key={b.id}
                        onClick={() => setSelectedBarber(b.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          active
                            ? 'border-amber-500 bg-amber-500/10'
                            : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
                        }`}
                      >
                        <p className="font-semibold text-sm">{b.name}</p>
                        {b.specialty && (
                          <p className="truncate text-[11px] text-zinc-400">{b.specialty}</p>
                        )}
                        <span
                          className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            b.is_busy
                              ? 'bg-red-500/15 text-red-400'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          {b.is_busy ? 'En silla ahora' : 'Disponible'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Fecha y hora */}
              <section>
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                  3. Fecha y hora
                </h2>
                <input
                  type="date"
                  min={todayISO()}
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="mb-3 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                {loadingSlots ? (
                  <p className="text-xs text-zinc-400">Buscando horarios libres...</p>
                ) : slots.length === 0 ? (
                  <p className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs text-zinc-400">
                    No hay horarios disponibles para esta fecha. Prueba otro día o barbero.
                  </p>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {slots.map((slot) => (
                      <button
                        type="button"
                        key={slot}
                        onClick={() => setSelectedSlot(slot)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          selectedSlot === slot
                            ? 'border-amber-500 bg-amber-500 text-zinc-950'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* 4. Tus datos */}
              <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  4. Tus datos para confirmación por WhatsApp
                </h2>
                <input
                  required
                  placeholder="Tu nombre completo"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <input
                  required
                  type="tel"
                  placeholder="Tu WhatsApp (ej: 3001234567)"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <label className="flex items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={favBarber}
                    onChange={(e) => setFavBarber(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 accent-amber-500"
                  />
                  Guardar como mi barbero favorito
                </label>
                <button
                  type="submit"
                  disabled={submitting || !selectedSlot}
                  className="w-full rounded-xl py-3.5 text-sm font-bold text-zinc-950 transition disabled:opacity-40"
                  style={{ backgroundColor: accent }}
                >
                  {submitting ? 'Confirmando...' : 'Confirmar cita ahora'}
                </button>
              </section>
            </form>
          )
        )}

        {/* TAB 2: FILA VIRTUAL */}
        {tab === 'queue' && (
          <div className="space-y-4">
            {queueResult ? (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
                <h2 className="mt-2 text-xl font-bold">¡Turno #{queueResult.position} asignado!</h2>
                <p className="mt-1 text-sm text-zinc-300">
                  Barbero: <strong>{queueResult.barber_name}</strong> · Espera estimada:{' '}
                  <strong>~{queueResult.estimated_wait_min} min</strong>
                </p>
                <p className="mt-2 text-xs text-zinc-400">
                  Te avisaremos por WhatsApp cuando falte poco para pasar a silla.
                </p>
                <button
                  onClick={() => setQueueResult(null)}
                  className="mt-4 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-semibold ring-1 ring-zinc-700"
                >
                  Listo
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleJoinQueue}
                className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
              >
                <h2 className="text-base font-bold">Entrar a la fila sin esperar en el local</h2>
                <p className="text-xs text-zinc-400">
                  Actualmente hay <strong>{live_queue.waiting_count}</strong> persona(s) en fila
                  (~{live_queue.estimated_wait_min} min).
                </p>
                <select
                  value={queueService}
                  onChange={(e) => setQueueService(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm"
                >
                  <option value="">Servicio (opcional)</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatCOP(s.price_cop)}
                    </option>
                  ))}
                </select>
                <select
                  value={queueBarber}
                  onChange={(e) => setQueueBarber(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm"
                >
                  <option value="">Primer barbero disponible</option>
                  {barbers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.is_busy ? 'En silla' : 'Libre'})
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Tu nombre"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm"
                />
                <input
                  required
                  type="tel"
                  placeholder="Tu WhatsApp (ej: 3001234567)"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl py-3 text-sm font-bold text-zinc-950"
                  style={{ backgroundColor: accent }}
                >
                  {submitting ? 'Asignando turno...' : 'Tomar turno virtual'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: PROMOS Y TARJETA DE SELLOS */}
        {tab === 'loyalty' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Award className="h-4 w-4 text-amber-400" />
                Consulta tu tarjeta de sellos
              </h2>
              <form onSubmit={handleCheckLoyalty} className="mt-3 flex gap-2">
                <input
                  required
                  type="tel"
                  placeholder="Tu número WhatsApp"
                  value={loyaltyPhone}
                  onChange={(e) => setLoyaltyPhone(e.target.value)}
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl px-4 py-2 text-xs font-bold text-zinc-950"
                  style={{ backgroundColor: accent }}
                >
                  Ver
                </button>
              </form>
              {loyaltyData && (
                <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                  <p className="text-sm font-semibold">
                    {loyaltyData.found ? loyaltyData.customer_name : 'Aún sin cortes registrados'}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Llevas{' '}
                    <strong className="text-amber-400">{loyaltyData.loyalty_stamps}</strong> de{' '}
                    <strong>{loyaltyData.target_cuts}</strong> cortes para tu premio.
                  </p>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {Array.from({ length: loyaltyData.target_cuts }).map((_, idx) => {
                      const filled = idx < (loyaltyData.loyalty_stamps % loyaltyData.target_cuts || (loyaltyData.loyalty_stamps > 0 ? loyaltyData.target_cuts : 0));
                      return (
                        <div
                          key={idx}
                          className={`flex h-10 items-center justify-center rounded-lg border text-xs font-bold ${
                            filled
                              ? 'border-amber-500 bg-amber-500/20 text-amber-400'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-600'
                          }`}
                        >
                          {filled ? '★' : idx + 1}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section>
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                <Flame className="h-4 w-4 text-amber-400" />
                Promociones activas
              </h2>
              {promotions.length === 0 ? (
                <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-xs text-zinc-400">
                  No hay promociones activas en este momento.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {promotions.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-bold text-sm">{p.title}</h3>
                        {p.discount_text && (
                          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-zinc-950">
                            {p.discount_text}
                          </span>
                        )}
                      </div>
                      {p.description && (
                        <p className="mt-1 text-xs text-zinc-300">{p.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
