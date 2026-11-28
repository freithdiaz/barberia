import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Clock, Flame, Loader2, Scissors, Users, Wifi } from "lucide-react";
import { apiRequest, getWsUrl } from "../lib/api";
import { getBarberAvatar } from "../lib/media";
import CinematicBackdrop from "../components/CinematicBackdrop";

export default function TvDisplay() {
  const { slug } = useParams();
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [wsOk, setWsOk] = useState(false);
  const [nowStr, setNowStr] = useState("");
  const [promoIdx, setPromoIdx] = useState(0);

  const loadBoard = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/public/${slug}/tv`, { auth: false });
      setBoard(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadBoard();
    const poll = setInterval(loadBoard, 20000);
    return () => clearInterval(poll);
  }, [loadBoard]);

  // Reloj en vivo
  useEffect(() => {
    const tick = () =>
      setNowStr(
        new Date().toLocaleTimeString("es-CO", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      );
    tick();
    const t = setInterval(tick, 10000);
    return () => clearInterval(t);
  }, []);

  // Rotacion de promos
  useEffect(() => {
    if (!board?.promotions?.length) return;
    const t = setInterval(() => {
      setPromoIdx((p) => (p + 1) % board.promotions.length);
    }, 7000);
    return () => clearInterval(t);
  }, [board?.promotions?.length]);

  // WebSocket en vivo
  useEffect(() => {
    if (!slug) return;
    let ws;
    let ping;
    try {
      ws = new WebSocket(getWsUrl(slug));
      ws.onopen = () => {
        setWsOk(true);
        ping = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, 25000);
      };
      ws.onclose = () => setWsOk(false);
      ws.onmessage = () => {
        loadBoard();
      };
    } catch {
      // ignore
    }
    return () => {
      if (ping) clearInterval(ping);
      if (ws) ws.close();
    };
  }, [slug, loadBoard]);

  if (loading || !board) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="h-10 w-10 animate-spin text-amber-400" />
      </div>
    );
  }

  const { shop, barbers, queue, upcoming, promotions } = board;
  const accent = shop.accent_color || "#F59E0B";
  const publicUrl = `${window.location.origin}/b/${shop.slug}`;
  const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(
    publicUrl
  )}`;
  const activePromo = promotions?.length ? promotions[promoIdx % promotions.length] : null;

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950 text-zinc-100 flex flex-col">
      <CinematicBackdrop
        intervalMs={10000}
        overlayClassName="bg-zinc-950/88"
      />

      {/* Top Header TV */}
      <header className="relative z-10 flex items-center justify-between border-b border-white/10 px-8 py-5 bg-black/40 backdrop-blur-md">
        <div className="flex items-center gap-4">
          {shop.logo_url ? (
            <img
              src={shop.logo_url}
              alt={shop.name}
              className="h-14 w-14 rounded-2xl object-cover border border-white/20"
            />
          ) : (
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-zinc-950"
              style={{ backgroundColor: accent }}
            >
              <Scissors className="h-7 w-7" />
            </div>
          )}
          <div>
            <h1 className="font-display text-4xl font-bold uppercase tracking-wider text-white leading-none">
              {shop.name}
            </h1>
            <p className="text-sm text-zinc-400 mt-1">{shop.address || "Tablero en Vivo"}</p>
          </div>
        </div>

        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-300">
            <Wifi className="h-3.5 w-3.5" /> {wsOk ? "EN VIVO" : "SINCRONIZANDO"}
          </span>
          <p className="font-display text-4xl font-bold text-amber-400">{nowStr}</p>
        </div>
      </header>

      {/* Main Grid TV */}
      <main className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 lg:p-8">
        {/* Columna Izquierda (8/12): Barberos + Fila Virtual */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* Estado de Sillas */}
          <section className="glass-card p-6">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-amber-400 mb-4 flex items-center gap-2">
              <Scissors className="h-5 w-5" /> Estado de Sillas
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {barbers.map((b, idx) => (
                <div
                  key={b.id}
                  className={`rounded-2xl border-2 p-4 flex items-center gap-4 transition ${
                    b.is_busy
                      ? "border-red-500/60 bg-red-950/30"
                      : "border-emerald-500/60 bg-emerald-950/25"
                  }`}
                >
                  <img
                    src={getBarberAvatar(b, idx)}
                    alt={b.name}
                    className="h-16 w-16 rounded-full object-cover border-2 border-white/20 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-lg font-bold text-white truncate">{b.name}</p>
                    <p
                      className={`text-sm font-extrabold uppercase tracking-wide ${
                        b.is_busy ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {b.is_busy ? "🔴 EN SILLA" : "🟢 DISPONIBLE"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fila Virtual + Proximas Citas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1">
            <section className="glass-card p-6">
              <h2 className="font-display text-xl font-bold uppercase tracking-wider text-amber-400 mb-4 flex items-center gap-2">
                <Users className="h-5 w-5" /> Fila Virtual ({queue.length})
              </h2>
              {queue.length === 0 ? (
                <p className="text-zinc-400 text-base py-6">
                  ¡Sin fila en este momento! Escanea el QR para pasar de inmediato.
                </p>
              ) : (
                <div className="space-y-3">
                  {queue.slice(0, 6).map((q) => (
                    <div
                      key={q.position}
                      className="flex items-center justify-between rounded-2xl border border-white/10 bg-zinc-900/80 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 font-display text-xl font-bold text-zinc-950">
                          #{q.position}
                        </span>
                        <span className="text-lg font-bold text-white">{q.customer_name}</span>
                      </div>
                      <span className="text-xs font-semibold text-zinc-400">con {q.barber_name}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="glass-card p-6">
              <h2 className="font-display text-xl font-bold uppercase tracking-wider text-amber-400 mb-4 flex items-center gap-2">
                <Clock className="h-5 w-5" /> Próximas Citas Hoy
              </h2>
              {upcoming.length === 0 ? (
                <p className="text-zinc-400 text-base py-6">Agenda abierta para walk-ins.</p>
              ) : (
                <div className="space-y-3">
                  {upcoming.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-2xl border border-white/10 bg-zinc-900/80 px-4 py-3"
                    >
                      <div>
                        <p className="text-lg font-bold text-white">{a.customer_name}</p>
                        <p className="text-xs text-zinc-400">con {a.barber_name}</p>
                      </div>
                      <span className="rounded-xl bg-amber-500/20 px-3 py-1.5 text-sm font-extrabold text-amber-300">
                        {a.time}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Columna Derecha (4/12): QR Gigante + Promo Rotativa */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <section className="glass-card p-6 flex flex-col items-center text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-400">
              Escanea con tu celular
            </p>
            <h2 className="font-display text-2xl font-bold uppercase mt-1 text-white">
              Agenda o Toma Turno
            </h2>
            <div className="mt-4 rounded-2xl bg-white p-3 shadow-2xl">
              <img src={qrApiUrl} alt="QR Barbería" className="h-52 w-52" />
            </div>
            <p className="mt-3 text-xs text-zinc-400 break-all">{publicUrl}</p>
          </section>

          {activePromo && (
            <section className="glass-card p-6 border-2 border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-zinc-950/80 to-zinc-950/90 flex-1 flex flex-col justify-center">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest">
                <Flame className="h-4 w-4" /> Promoción Activa
              </div>
              <h3 className="mt-2 font-display text-3xl font-bold uppercase text-white">
                {activePromo.title}
              </h3>
              {activePromo.discount_text && (
                <span className="mt-3 w-fit rounded-xl bg-amber-500 px-4 py-1.5 font-display text-xl font-bold text-zinc-950">
                  {activePromo.discount_text}
                </span>
              )}
              {activePromo.description && (
                <p className="mt-3 text-sm text-zinc-300 leading-relaxed">
                  {activePromo.description}
                </p>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
