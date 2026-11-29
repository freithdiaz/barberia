import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  DollarSign,
  Loader2,
  LogOut,
  Power,
  Save,
  Scissors,
  Trash2,
  UserX,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiRequest, apiUploadFile } from "../lib/api";
import { formatCop, formatShortDate, formatShortTime, todayIsoDate } from "../lib/format";
import CinematicBackdrop from "../components/CinematicBackdrop";

const WEEK_DAYS = [
  { key: "0", label: "Lunes" },
  { key: "1", label: "Martes" },
  { key: "2", label: "Miércoles" },
  { key: "3", label: "Jueves" },
  { key: "4", label: "Viernes" },
  { key: "5", label: "Sábado" },
  { key: "6", label: "Domingo" },
];

function padHour(h, fallback) {
  if (typeof h === "string" && h.includes(":")) return h.slice(0, 5);
  const num = Number(h);
  const safe = Number.isFinite(num) ? Math.max(0, Math.min(23, Math.trunc(num))) : fallback;
  return `${String(safe).padStart(2, "0")}:00`;
}

function buildDefaultBarberSchedule(shopOpen = 8, shopClose = 20, shopWeeklyJson = null) {
  let shopWeekly = {};
  if (shopWeeklyJson) {
    try {
      shopWeekly = JSON.parse(shopWeeklyJson) || {};
    } catch {
      shopWeekly = {};
    }
  }
  const out = {};
  for (const d of WEEK_DAYS) {
    const sCfg = shopWeekly[d.key];
    out[d.key] = {
      working: sCfg ? !sCfg.closed : true,
      open: padHour(sCfg?.open, shopOpen),
      close: padHour(sCfg?.close, shopClose),
      break_start: "",
      break_end: "",
    };
  }
  return out;
}

export default function BarberDashboard() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState("agenda"); // agenda | schedule
  const [targetDate, setTargetDate] = useState(todayIsoDate());
  const [allShop, setAllShop] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);

  const [isBusy, setIsBusy] = useState(Boolean(user?.is_busy));
  const [busyLoading, setBusyLoading] = useState(false);

  // Horario y disponibilidad propia del barbero
  const [schedule, setSchedule] = useState(() => buildDefaultBarberSchedule(8, 20));
  const [shopBounds, setShopBounds] = useState({ open: 8, close: 20 });
  const [blocks, setBlocks] = useState([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Modal cobrar / Mini POS
  const [closingAppt, setClosingAppt] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("efectivo");
  const [tipCop, setTipCop] = useState(0);
  const [styleNotes, setStyleNotes] = useState("");
  const [cutPhotoUrl, setCutPhotoUrl] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [closingBusy, setClosingBusy] = useState(false);

  // Modal bloqueo rapido
  const [blockModal, setBlockModal] = useState(false);
  const [blockDate, setBlockDate] = useState(todayIsoDate());
  const [blockStart, setBlockStart] = useState("12:00");
  const [blockEnd, setBlockEnd] = useState("13:00");
  const [blockReason, setBlockReason] = useState("Almuerzo");
  const [blockBusy, setBlockBusy] = useState(false);

  const loadAgenda = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest(
        `/api/barber/agenda?target_date=${targetDate}&all_shop=${allShop}`
      );
      setAppointments(res.appointments || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [targetDate, allShop]);

  const loadSchedule = useCallback(async () => {
    setScheduleLoading(true);
    try {
      const res = await apiRequest("/api/barber/schedule");
      const openH = res.shop_open_hour ?? 8;
      const closeH = res.shop_close_hour ?? 20;
      setShopBounds({ open: openH, close: closeH });
      setBlocks(res.blocks || []);

      const base = buildDefaultBarberSchedule(openH, closeH, res.shop_weekly_schedule_json);
      if (res.weekly_schedule_json) {
        try {
          const parsed = JSON.parse(res.weekly_schedule_json);
          const merged = { ...base };
          for (const d of WEEK_DAYS) {
            if (parsed[d.key] && typeof parsed[d.key] === "object") {
              merged[d.key] = {
                working:
                  parsed[d.key].working !== undefined
                    ? Boolean(parsed[d.key].working)
                    : !parsed[d.key].closed,
                open: padHour(parsed[d.key].open, openH),
                close: padHour(parsed[d.key].close, closeH),
                break_start: parsed[d.key].break_start || "",
                break_end: parsed[d.key].break_end || "",
              };
            }
          }
          setSchedule(merged);
        } catch {
          setSchedule(base);
        }
      } else {
        setSchedule(base);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setScheduleLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgenda();
  }, [loadAgenda]);

  useEffect(() => {
    if (tab === "schedule") loadSchedule();
  }, [tab, loadSchedule]);

  async function toggleBusy() {
    setBusyLoading(true);
    try {
      const next = !isBusy;
      await apiRequest("/api/barber/busy", {
        method: "PATCH",
        body: {
          is_busy: next,
          busy_message: next ? "En silla atendiendo, el bot agenda por mí." : null,
        },
      });
      setIsBusy(next);
    } catch (err) {
      alert(err.message);
    } finally {
      setBusyLoading(false);
    }
  }

  async function handleSaveSchedule(e) {
    e.preventDefault();
    setSavingSchedule(true);
    try {
      await apiRequest("/api/barber/schedule", {
        method: "PATCH",
        body: {
          weekly_schedule_json: JSON.stringify(schedule),
        },
      });
      alert("Tu horario y disponibilidad fueron actualizados.");
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingSchedule(false);
    }
  }

  function handleCopyMondayToActive() {
    const mon = schedule["0"];
    if (!mon) return;
    setSchedule((prev) => {
      const next = { ...prev };
      for (const d of WEEK_DAYS) {
        if (d.key === "0") continue;
        if (next[d.key]?.working) {
          next[d.key] = {
            ...next[d.key],
            open: mon.open,
            close: mon.close,
            break_start: mon.break_start,
            break_end: mon.break_end,
          };
        }
      }
      return next;
    });
  }

  async function handleComplete(e) {
    e.preventDefault();
    if (!closingAppt) return;
    setClosingBusy(true);
    try {
      const res = await apiRequest(`/api/barber/appointments/${closingAppt.id}/complete`, {
        method: "POST",
        body: {
          payment_method: paymentMethod,
          tip_cop: Number(tipCop || 0),
          products: [],
          style_notes: styleNotes.trim() || null,
          last_cut_photo_url: cutPhotoUrl || null,
        },
      });
      alert(
        `Corte cobrado: ${formatCop(res.total_cop)}\nTu comisión: ${formatCop(res.barber_commission_cop)}`
      );
      setClosingAppt(null);
      setCutPhotoUrl("");
      loadAgenda();
    } catch (err) {
      alert(err.message);
    } finally {
      setClosingBusy(false);
    }
  }

  async function handleNoShow(apptId) {
    if (!window.confirm("¿Marcar esta cita como plantón (No-Show)?")) return;
    try {
      await apiRequest(`/api/barber/appointments/${apptId}/no-show`, { method: "POST" });
      loadAgenda();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleCreateBlock(e) {
    e.preventDefault();
    setBlockBusy(true);
    try {
      await apiRequest("/api/barber/blocks", {
        method: "POST",
        body: {
          start_at: `${blockDate}T${blockStart}:00`,
          end_at: `${blockDate}T${blockEnd}:00`,
          reason: blockReason,
        },
      });
      setBlockModal(false);
      if (tab === "schedule") loadSchedule();
      alert("Franja bloqueada correctamente.");
    } catch (err) {
      alert(err.message);
    } finally {
      setBlockBusy(false);
    }
  }

  async function handleDeleteBlock(blockId) {
    if (!window.confirm("¿Eliminar este bloqueo y liberar la franja?")) return;
    try {
      await apiRequest(`/api/barber/blocks/${blockId}`, { method: "DELETE" });
      setBlocks((prev) => prev.filter((b) => b.id !== blockId));
    } catch (err) {
      alert(err.message);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 pb-16 overflow-x-hidden">
      <header className="relative overflow-hidden border-b border-zinc-900">
        <CinematicBackdrop
          intervalMs={9000}
          overlayClassName="bg-gradient-to-r from-zinc-950/90 via-zinc-950/80 to-zinc-950/90"
        />
        <div className="relative z-10 mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8 py-4 sm:py-5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 shadow-lg shadow-amber-500/20">
              <Scissors className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg sm:text-xl font-bold uppercase tracking-wide leading-tight text-white">
                {user?.name}
              </h1>
              <p className="truncate text-[11px] font-medium text-amber-400/90">
                Panel de Barbero • En Vivo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {user?.role === "owner" && (
              <Link to="/owner" className="btn-secondary text-xs py-2 px-2.5 sm:px-3 whitespace-nowrap">
                Ir a Dueño
              </Link>
            )}
            <button
              onClick={logout}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/40 text-zinc-300 backdrop-blur hover:border-red-500/40 hover:text-white"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-5 space-y-4 sm:space-y-5">
        {/* Switch grande Modo Ocupado */}
        <section
          className={`card p-4 border-2 transition ${
            isBusy ? "border-red-500/50 bg-red-950/20" : "border-emerald-500/40 bg-emerald-950/15"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Estado en Silla
              </p>
              <p className={`text-sm sm:text-base font-extrabold mt-0.5 leading-snug ${isBusy ? "text-red-400" : "text-emerald-400"}`}>
                {isBusy ? "🔴 EN SILLA (Bot atendiendo)" : "🟢 DISPONIBLE"}
              </p>
            </div>
            <button
              onClick={toggleBusy}
              disabled={busyLoading}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition whitespace-nowrap ${
                isBusy
                  ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                  : "bg-red-500 text-white hover:bg-red-400"
              }`}
            >
              {busyLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              {isBusy ? "Marcar Libre" : "Ocupado"}
            </button>
          </div>
        </section>

        {/* Tabs: Mi Agenda | Mi Horario y Disponibilidad */}
        <div className="grid grid-cols-2 sm:inline-flex gap-2 w-full sm:w-auto">
          <button
            onClick={() => setTab("agenda")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
              tab === "agenda"
                ? "bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20"
                : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Mi Agenda</span>
          </button>
          <button
            onClick={() => setTab("schedule")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
              tab === "schedule"
                ? "bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20"
                : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            <CalendarClock className="h-4 w-4 shrink-0" />
            <span className="truncate">Mi Horario</span>
          </button>
        </div>

        {/* TAB 1: MI AGENDA */}
        {tab === "agenda" && (
          <>
            <section className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-400" />
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100"
                />
                {user?.role === "owner" && (
                  <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                    <input
                      type="checkbox"
                      checked={allShop}
                      onChange={(e) => setAllShop(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Toda la barbería
                  </label>
                )}
              </div>

              <button
                onClick={() => {
                  setBlockDate(targetDate);
                  setBlockModal(true);
                }}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <Coffee className="h-3.5 w-3.5" /> Bloquear hora
              </button>
            </section>

            {loading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              </div>
            ) : appointments.length === 0 ? (
              <div className="card p-8 text-center text-sm text-zinc-400">
                No tienes citas agendadas para esta fecha.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {appointments.map((a) => {
                  const isDone = a.status === "completed";
                  const isNoShow = a.status === "no_show";
                  return (
                    <div key={a.id} className="card p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-300">
                              <Clock className="h-3 w-3" /> {formatShortTime(a.scheduled_at)}
                            </span>
                            <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                              {a.source}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                isDone
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : isNoShow
                                  ? "bg-red-500/15 text-red-400"
                                  : "bg-zinc-800 text-zinc-300"
                              }`}
                            >
                              {a.status}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-bold text-sm">{a.customer.name}</h3>
                          <p className="text-xs text-zinc-400">
                            {a.service?.name || "Servicio"} • {formatCop(a.price_cop)} •{" "}
                            {a.customer.phone}
                          </p>
                        </div>

                        <div className="text-right text-xs">
                          <span className="text-amber-400 font-semibold">
                            ⭐ {a.customer.loyalty_stamps} sellos
                          </span>
                          {a.customer.no_show_count > 0 && (
                            <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-red-400">
                              <AlertTriangle className="h-3 w-3" /> {a.customer.no_show_count} plantón(es)
                            </p>
                          )}
                        </div>
                      </div>

                      {a.notes && (
                        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 font-medium">
                          💇 {a.notes}
                        </div>
                      )}

                      {a.customer.style_notes && (
                        <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-300">
                          <span className="text-zinc-500 font-semibold">El mismo de siempre: </span>
                          {a.customer.style_notes}
                        </div>
                      )}

                      {!isDone && !isNoShow && (
                        <div className="flex gap-2 pt-1">
                          <button
                            onClick={() => {
                              setClosingAppt(a);
                              setPaymentMethod("efectivo");
                              setTipCop(0);
                              setStyleNotes(a.customer.style_notes || "");
                            }}
                            className="btn-primary flex-1 py-2 text-xs"
                          >
                            <DollarSign className="h-3.5 w-3.5" /> Cobrar y cerrar
                          </button>
                          <button
                            onClick={() => handleNoShow(a.id)}
                            className="btn-secondary py-2 px-3 text-xs text-red-300 hover:bg-red-950/40"
                            title="Marcar plantón"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 2: MI HORARIO Y DISPONIBILIDAD */}
        {tab === "schedule" && (
          <div className="space-y-5">
            {scheduleLoading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              </div>
            ) : (
              <>
                <form onSubmit={handleSaveSchedule} className="card p-4 sm:p-5 space-y-4 overflow-hidden">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-bold text-base text-white flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 shrink-0 text-amber-400" /> Días y Horario Laboral
                      </h2>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Define qué días trabajas, tu hora de entrada/salida y tu descanso opcional.
                        Horario base del local: {shopBounds.open}:00 – {shopBounds.close}:00.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyMondayToActive}
                      className="btn-secondary py-2 px-3 text-xs w-full sm:w-auto shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5 text-amber-400" /> Copiar horario del Lunes
                    </button>
                  </div>

                  <div className="space-y-3">
                    {WEEK_DAYS.map((d) => {
                      const cfg = schedule[d.key] || {
                        working: true,
                        open: "08:00",
                        close: "20:00",
                        break_start: "",
                        break_end: "",
                      };
                      return (
                        <div
                          key={d.key}
                          className={`rounded-xl border p-3 text-xs transition overflow-hidden ${
                            cfg.working
                              ? "border-zinc-800 bg-zinc-950/80"
                              : "border-zinc-900 bg-zinc-950/40 opacity-70"
                          }`}
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="flex items-center justify-between lg:justify-start gap-3 lg:w-44 shrink-0">
                              <span className="font-bold text-sm text-white">{d.label}</span>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(cfg.working)}
                                  onChange={(e) =>
                                    setSchedule((prev) => ({
                                      ...prev,
                                      [d.key]: { ...cfg, working: e.target.checked },
                                    }))
                                  }
                                  className="accent-emerald-500 h-4 w-4"
                                />
                                <span
                                  className={`font-semibold ${
                                    cfg.working ? "text-emerald-400" : "text-zinc-500"
                                  }`}
                                >
                                  {cfg.working ? "Trabaja" : "Descansa"}
                                </span>
                              </label>
                            </div>

                            {cfg.working ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                                {/* Turno */}
                                <div className="space-y-1 min-w-0">
                                  <span className="block text-[11px] font-semibold text-zinc-400">
                                    Turno (Entrada – Salida)
                                  </span>
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="time"
                                      value={cfg.open}
                                      onChange={(e) =>
                                        setSchedule((prev) => ({
                                          ...prev,
                                          [d.key]: { ...cfg, open: e.target.value },
                                        }))
                                      }
                                      className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white"
                                    />
                                    <input
                                      type="time"
                                      value={cfg.close}
                                      onChange={(e) =>
                                        setSchedule((prev) => ({
                                          ...prev,
                                          [d.key]: { ...cfg, close: e.target.value },
                                        }))
                                      }
                                      className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white"
                                    />
                                  </div>
                                </div>

                                {/* Almuerzo / Descanso */}
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-semibold text-zinc-400">
                                      Almuerzo (opcional)
                                    </span>
                                    {(cfg.break_start || cfg.break_end) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSchedule((prev) => ({
                                            ...prev,
                                            [d.key]: { ...cfg, break_start: "", break_end: "" },
                                          }))
                                        }
                                        className="text-[11px] text-zinc-400 hover:text-red-400 inline-flex items-center gap-0.5"
                                        title="Quitar descanso"
                                      >
                                        <X className="h-3 w-3" /> Quitar
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="time"
                                      value={cfg.break_start || ""}
                                      onChange={(e) =>
                                        setSchedule((prev) => ({
                                          ...prev,
                                          [d.key]: { ...cfg, break_start: e.target.value },
                                        }))
                                      }
                                      className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200"
                                      title="Inicio almuerzo (opcional)"
                                    />
                                    <input
                                      type="time"
                                      value={cfg.break_end || ""}
                                      onChange={(e) =>
                                        setSchedule((prev) => ({
                                          ...prev,
                                          [d.key]: { ...cfg, break_end: e.target.value },
                                        }))
                                      }
                                      className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200"
                                      title="Fin almuerzo (opcional)"
                                    />
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs font-semibold text-zinc-500">
                                Sin citas disponibles este día
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    disabled={savingSchedule}
                    className="btn-primary w-full py-3"
                  >
                    {savingSchedule ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="h-4 w-4" /> Guardar mi Horario y Disponibilidad
                      </>
                    )}
                  </button>
                </form>

                {/* Bloqueos puntuales (diligencias, permisos, vacaciones) */}
                <section className="card p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-base text-white flex items-center gap-2">
                        <Coffee className="h-4 w-4 text-amber-400" /> Bloqueos Puntuales ({blocks.length})
                      </h2>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Bloquea horas sueltas o días específicos sin cambiar tu horario semanal.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setBlockDate(todayIsoDate());
                        setBlockModal(true);
                      }}
                      className="btn-secondary py-2 px-3 text-xs"
                    >
                      + Nuevo bloqueo
                    </button>
                  </div>

                  {blocks.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">
                      No tienes bloqueos futuros programados.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {blocks.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-bold text-white">{b.reason}</p>
                            <p className="text-zinc-400 mt-0.5">
                              {formatShortDate(b.start_at)} • {formatShortTime(b.start_at)} –{" "}
                              {formatShortTime(b.end_at)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteBlock(b.id)}
                            className="rounded-lg border border-zinc-700 p-1.5 text-zinc-400 hover:border-red-500 hover:text-red-400"
                            title="Eliminar bloqueo"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>

      {/* Modal Cobrar Cita + Ficha tecnica */}
      {closingAppt && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4">
          <div className="card w-full max-w-sm bg-zinc-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Cobrar — {closingAppt.customer.name}</h3>
              <button onClick={() => setClosingAppt(null)} className="text-zinc-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleComplete} className="space-y-3">
              <div className="rounded-xl bg-zinc-950 p-3 text-xs flex justify-between">
                <span className="text-zinc-400">Servicio ({closingAppt.service?.name})</span>
                <span className="font-bold text-amber-400">{formatCop(closingAppt.price_cop)}</span>
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">Método de pago</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="input-field"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="nequi">Nequi</option>
                  <option value="daviplata">Daviplata</option>
                  <option value="tarjeta">Tarjeta</option>
                  <option value="transferencia">Transferencia</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">Propina (COP)</label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={tipCop}
                  onChange={(e) => setTipCop(e.target.value)}
                  className="input-field"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Ficha técnica ("El mismo de siempre")
                </label>
                <textarea
                  rows={2}
                  value={styleNotes}
                  onChange={(e) => setStyleNotes(e.target.value)}
                  placeholder="Ej. Fade medio con 0.5, barba perfilada a navaja..."
                  className="input-field"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Foto del corte (opcional, desde cámara o galería)
                </label>
                <div className="flex items-center gap-2">
                  <label className="btn-secondary flex-1 py-2 text-xs cursor-pointer">
                    {uploadingPhoto ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Camera className="h-4 w-4 text-amber-400" />
                        {cutPhotoUrl ? "Cambiar foto" : "Subir foto del corte"}
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingPhoto(true);
                        try {
                          const up = await apiUploadFile("/api/barber/upload", file);
                          setCutPhotoUrl(up.url);
                        } catch (err) {
                          alert(err.message);
                        } finally {
                          setUploadingPhoto(false);
                        }
                      }}
                    />
                  </label>
                  {cutPhotoUrl && (
                    <img
                      src={cutPhotoUrl}
                      alt="Corte"
                      className="h-10 w-10 rounded-lg object-cover border border-amber-500/40"
                    />
                  )}
                </div>
              </div>

              <button type="submit" disabled={closingBusy} className="btn-primary w-full">
                {closingBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Confirmar cobro
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Bloqueo Rapido */}
      {blockModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4">
          <div className="card w-full max-w-sm bg-zinc-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Bloqueo rápido</h3>
              <button onClick={() => setBlockModal(false)} className="text-zinc-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateBlock} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Fecha</label>
                <input
                  type="date"
                  value={blockDate}
                  min={todayIsoDate()}
                  onChange={(e) => setBlockDate(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Desde</label>
                  <input
                    type="time"
                    value={blockStart}
                    onChange={(e) => setBlockStart(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Hasta</label>
                  <input
                    type="time"
                    value={blockEnd}
                    onChange={(e) => setBlockEnd(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Motivo</label>
                <input
                  type="text"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  className="input-field"
                />
              </div>
              <button type="submit" disabled={blockBusy} className="btn-primary w-full">
                {blockBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Guardar bloqueo"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
