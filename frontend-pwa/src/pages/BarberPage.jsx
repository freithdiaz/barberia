import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  Power,
  RefreshCw,
  Scissors,
  UserX,
} from 'lucide-react';
import PrivateHeader from '../components/PrivateHeader';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatCOP, todayISO } from '../lib/api';

export default function BarberPage() {
  const { user, setUser } = useAuth();
  const [targetDate, setTargetDate] = useState(todayISO());
  const [allShop, setAllShop] = useState(user?.role === 'owner');
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(Boolean(user?.is_busy));
  const [busyMsg, setBusyMsg] = useState(user?.busy_message || 'En silla, respondo en un momento');
  const [feedback, setFeedback] = useState('');

  // Modal Mini POS (completar cita)
  const [closingAppt, setClosingAppt] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('efectivo');
  const [tipCop, setTipCop] = useState('0');
  const [styleNotes, setStyleNotes] = useState('');

  // Modal bloqueo rapido
  const [showBlock, setShowBlock] = useState(false);
  const [blockStart, setBlockStart] = useState('12:00');
  const [blockEnd, setBlockEnd] = useState('13:00');
  const [blockReason, setBlockReason] = useState('Almuerzo');

  const loadAgenda = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        target_date: targetDate,
        all_shop: String(allShop),
      });
      const res = await apiRequest(`/api/barber/agenda?${qs.toString()}`);
      setAppointments(res.appointments || []);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAgenda();
  }, [targetDate, allShop]);

  const toggleBusy = async () => {
    const next = !busy;
    try {
      const res = await apiRequest('/api/barber/busy', {
        method: 'PATCH',
        body: { is_busy: next, busy_message: busyMsg },
      });
      setBusy(res.is_busy);
      setUser((prev) => (prev ? { ...prev, is_busy: res.is_busy } : prev));
      setFeedback(res.is_busy ? 'Modo Ocupado (En silla) ACTIVADO' : 'Estado: Disponible');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleComplete = async (e) => {
    e.preventDefault();
    if (!closingAppt) return;
    try {
      const res = await apiRequest(`/api/barber/appointments/${closingAppt.id}/complete`, {
        method: 'POST',
        body: {
          payment_method: paymentMethod,
          tip_cop: Number(tipCop || 0),
          products: [],
          style_notes: styleNotes || null,
        },
      });
      setClosingAppt(null);
      setFeedback(
        `Cita cobrada: ${formatCOP(res.total_cop)} (Tu comisión: ${formatCOP(res.barber_commission_cop)})`
      );
      loadAgenda();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleNoShow = async (apptId) => {
    if (!window.confirm('¿Marcar esta cita como plantón (No-show)?')) return;
    try {
      const res = await apiRequest(`/api/barber/appointments/${apptId}/no-show`, {
        method: 'POST',
      });
      setFeedback(`Marcado como plantón. Historial cliente: ${res.customer_no_show_count} plantón(es).`);
      loadAgenda();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleCreateBlock = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/barber/blocks', {
        method: 'POST',
        body: {
          start_at: `${targetDate}T${blockStart}:00`,
          end_at: `${targetDate}T${blockEnd}:00`,
          reason: blockReason,
        },
      });
      setShowBlock(false);
      setFeedback(`Bloqueo creado (${blockStart} - ${blockEnd})`);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 pb-12 text-zinc-100">
      <PrivateHeader
        title="Panel de Barbero"
        subtitle={user?.name}
        extraLinks={user?.role === 'owner' ? [{ to: '/owner', label: 'Panel Dueño' }] : []}
      />

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-5">
        {feedback && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        {/* Switch Modo Ocupado (En silla) */}
        <section
          className={`rounded-2xl border p-4 transition ${
            busy
              ? 'border-red-500/40 bg-red-500/10'
              : 'border-emerald-500/30 bg-emerald-500/5'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Estado en tiempo real
              </p>
              <h2 className="text-lg font-extrabold">
                {busy ? '🔴 En silla (Ocupado)' : '🟢 Disponible para cortes'}
              </h2>
            </div>
            <button
              onClick={toggleBusy}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ${
                busy
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'bg-red-500 text-white'
              }`}
            >
              <Power className="h-4 w-4" />
              {busy ? 'Quedar libre' : 'Modo En Silla'}
            </button>
          </div>
          <input
            value={busyMsg}
            onChange={(e) => setBusyMsg(e.target.value)}
            placeholder="Mensaje corto cuando estés ocupado..."
            className="mt-3 w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300"
          />
        </section>

        {/* Controles de agenda */}
        <section className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium"
            />
            {user?.role === 'owner' && (
              <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={allShop}
                  onChange={(e) => setAllShop(e.target.checked)}
                  className="accent-amber-500"
                />
                Ver toda la barbería
              </label>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowBlock((v) => !v)}
              className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold hover:border-amber-500/50"
            >
              <Clock className="h-3.5 w-3.5 text-amber-400" />
              Bloqueo rápido
            </button>
            <button
              onClick={loadAgenda}
              className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-300 hover:text-amber-400"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </section>

        {showBlock && (
          <form
            onSubmit={handleCreateBlock}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:grid-cols-4"
          >
            <input
              type="time"
              value={blockStart}
              onChange={(e) => setBlockStart(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
            />
            <input
              type="time"
              value={blockEnd}
              onChange={(e) => setBlockEnd(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
            />
            <input
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Motivo"
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950"
            >
              Bloquear franja
            </button>
          </form>
        )}

        {/* Listado de citas */}
        <section className="space-y-3">
          {loading ? (
            <p className="text-center text-xs text-zinc-400">Cargando agenda...</p>
          ) : appointments.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-xs text-zinc-400">
              No hay citas registradas para {targetDate}.
            </div>
          ) : (
            appointments.map((a) => {
              const timeStr = new Date(a.scheduled_at).toLocaleTimeString('es-CO', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const done = a.status === 'completed' || a.status === 'no_show';
              return (
                <div
                  key={a.id}
                  className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-400">
                          {timeStr}
                        </span>
                        <span className="font-bold text-sm">{a.customer.name}</span>
                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] uppercase text-zinc-300">
                          {a.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        {a.service?.name || 'Turno fila'} · {formatCOP(a.price_cop)} · Barbero:{' '}
                        {a.barber.name} · Canal: {a.source}
                      </p>
                      {a.customer.style_notes && (
                        <p className="mt-1.5 flex items-center gap-1 rounded-lg bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300">
                          <Scissors className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span>
                            <strong>El mismo de siempre:</strong> {a.customer.style_notes}
                          </span>
                        </p>
                      )}
                      {a.customer.no_show_count > 0 && (
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-400">
                          <AlertTriangle className="h-3 w-3" />
                          Historial: {a.customer.no_show_count} plantón(es) previos
                        </p>
                      )}
                    </div>

                    {!done && (
                      <div className="flex flex-col gap-1.5 sm:flex-row">
                        <button
                          onClick={() => {
                            setClosingAppt(a);
                            setStyleNotes(a.customer.style_notes || '');
                            setTipCop('0');
                          }}
                          className="flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                        >
                          <DollarSign className="h-3.5 w-3.5" />
                          Cobrar
                        </button>
                        <button
                          onClick={() => handleNoShow(a.id)}
                          className="flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-xs font-semibold text-red-300"
                        >
                          <UserX className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </section>
      </main>

      {/* Modal Mini POS */}
      {closingAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleComplete}
            className="w-full max-w-md space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900 p-6"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              <h3 className="text-base font-bold">Cerrar y cobrar cita</h3>
            </div>
            <p className="text-xs text-zinc-400">
              {closingAppt.customer.name} · Servicio: {formatCOP(closingAppt.price_cop)}
            </p>

            <div>
              <label className="text-xs text-zinc-400">Método de pago</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm"
              >
                <option value="efectivo">Efectivo</option>
                <option value="nequi">Nequi</option>
                <option value="daviplata">Daviplata</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="transferencia">Transferencia</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-zinc-400">Propina (COP, 100% para el barbero)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={tipCop}
                onChange={(e) => setTipCop(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-xs text-zinc-400">
                Ficha técnica "El mismo de siempre" (ej: Fade bajo con 0.5, barba perfilada)
              </label>
              <textarea
                rows={2}
                value={styleNotes}
                onChange={(e) => setStyleNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setClosingAppt(null)}
                className="flex-1 rounded-xl border border-zinc-700 py-2.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-zinc-950"
              >
                Confirmar cobro
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
