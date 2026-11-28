import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Building2,
  PlusCircle,
  RefreshCw,
  RotateCw,
  TrendingUp,
} from 'lucide-react';
import PrivateHeader from '../components/PrivateHeader';
import { apiRequest, formatCOP } from '../lib/api';

export default function SaasAdminPage() {
  const [overview, setOverview] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [waSessions, setWaSessions] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [showNew, setShowNew] = useState(false);

  const [form, setForm] = useState({
    slug: '',
    name: '',
    address: '',
    whatsapp_phone: '',
    plan: 'barrio',
    monthly_price_cop: 85000,
    trial_days: 90,
    owner_name: '',
    owner_email: '',
    owner_password: '',
  });

  const loadAll = async () => {
    try {
      const [ov, tn, wa] = await Promise.all([
        apiRequest('/api/saas/overview'),
        apiRequest('/api/saas/tenants'),
        apiRequest('/api/saas/wa/sessions').catch(() => ({ sessions: [] })),
      ]);
      setOverview(ov);
      setTenants(tn);
      setWaSessions(wa.sessions || []);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateTenant = async (e) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/api/saas/tenants', {
        method: 'POST',
        body: {
          ...form,
          monthly_price_cop: Number(form.monthly_price_cop),
          trial_days: Number(form.trial_days),
        },
      });
      setShowNew(false);
      setForm({
        slug: '',
        name: '',
        address: '',
        whatsapp_phone: '',
        plan: 'barrio',
        monthly_price_cop: 85000,
        trial_days: 90,
        owner_name: '',
        owner_email: '',
        owner_password: '',
      });
      setFeedback('Barbería creada con 90 días de prueba y catálogo inicial.');
      loadAll();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const changeStatus = async (tenantId, status) => {
    try {
      await apiRequest(`/api/saas/tenants/${tenantId}`, {
        method: 'PATCH',
        body: { status },
      });
      setFeedback(`Estado actualizado a ${status}`);
      loadAll();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const restartSocket = async (slug) => {
    try {
      await apiRequest(`/api/saas/wa/sessions/${slug}/restart`, { method: 'POST' });
      setFeedback(`Socket WhatsApp reiniciado para ${slug}`);
      loadAll();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 pb-12 text-zinc-100">
      <PrivateHeader title="Super Admin SaaS" subtitle="Control global de barberías" />

      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-6">
        {feedback && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        {/* KPIs Globales */}
        {overview && (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <p className="text-xs text-zinc-400">MRR Mensual</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-400">
                {formatCOP(overview.mrr_cop)}
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <p className="text-xs text-zinc-400">Volumen (GMV)</p>
              <p className="mt-1 text-xl font-extrabold text-amber-400">
                {formatCOP(overview.gmv_cop)}
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <p className="text-xs text-zinc-400">Barberías</p>
              <p className="mt-1 text-xl font-extrabold">{overview.tenants.total}</p>
              <p className="text-[11px] text-zinc-400">
                {overview.tenants.active} act · {overview.tenants.trial} trial ·{' '}
                {overview.tenants.suspended} susp
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <p className="text-xs text-zinc-400">Citas (Web / WA)</p>
              <p className="mt-1 text-xl font-extrabold">{overview.traffic.total_bookings}</p>
              <p className="text-[11px] text-zinc-400">
                Web: {overview.traffic.web_bookings} · WA: {overview.traffic.whatsapp_bookings}
              </p>
            </div>
          </section>
        )}

        {/* Barberias */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Building2 className="h-5 w-5 text-amber-400" />
              Barberías registradas
            </h2>
            <div className="flex gap-2">
              <button
                onClick={loadAll}
                className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-300"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button
                onClick={() => setShowNew((v) => !v)}
                className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950"
              >
                <PlusCircle className="h-4 w-4" />
                Nueva barbería
              </button>
            </div>
          </div>

          {showNew && (
            <form
              onSubmit={handleCreateTenant}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Slug URL (ej: el-padrino)"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Nombre barbería"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                placeholder="Dirección"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Nombre dueño"
                value={form.owner_name}
                onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                required
                type="email"
                placeholder="Correo dueño"
                value={form.owner_email}
                onChange={(e) => setForm({ ...form, owner_email: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                required
                type="password"
                placeholder="Clave dueño (min 6)"
                value={form.owner_password}
                onChange={(e) => setForm({ ...form, owner_password: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <input
                placeholder="WhatsApp (ej: 573001234567)"
                value={form.whatsapp_phone}
                onChange={(e) => setForm({ ...form, whatsapp_phone: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              />
              <select
                value={form.plan}
                onChange={(e) => setForm({ ...form, plan: e.target.value })}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              >
                <option value="silla">Plan Silla</option>
                <option value="barrio">Plan Barrio</option>
                <option value="estudio">Plan Estudio</option>
              </select>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 py-2 text-xs font-bold text-zinc-950"
              >
                Crear con 90 días gratis
              </button>
            </form>
          )}

          <div className="space-y-2.5">
            {tenants.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm">{t.name}</span>
                    <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] uppercase text-amber-400">
                      {t.status}
                    </span>
                    <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                      WA: {t.wa_status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    /b/{t.slug} · Plan {t.plan} ({formatCOP(t.monthly_price_cop)}/mes)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Link
                    to={`/b/${t.slug}`}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-amber-500"
                  >
                    Ver PWA
                  </Link>
                  {['active', 'trial', 'suspended'].map((st) => (
                    <button
                      key={st}
                      disabled={t.status === st}
                      onClick={() => changeStatus(t.id, st)}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] capitalize text-zinc-300 hover:border-amber-500 disabled:opacity-30"
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Sesiones WhatsApp en vivo */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Activity className="h-5 w-5 text-emerald-400" />
            Sesiones activas en wa-gateway
          </h2>
          {waSessions.length === 0 ? (
            <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-xs text-zinc-400">
              No hay sockets activos reportados en este momento.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {waSessions.map((s) => (
                <div
                  key={s.tenantId}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5"
                >
                  <div>
                    <p className="text-sm font-bold">{s.tenantId}</p>
                    <p className="text-xs text-zinc-400">
                      Estado: {s.status} {s.phone ? `· ${s.phone}` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => restartSocket(s.tenantId)}
                    className="flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs hover:border-amber-500"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Reiniciar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
