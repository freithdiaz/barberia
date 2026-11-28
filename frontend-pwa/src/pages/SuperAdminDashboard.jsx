import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ExternalLink,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Store,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiRequest } from "../lib/api";
import { formatCop, formatShortDate } from "../lib/format";
import CinematicBackdrop from "../components/CinematicBackdrop";

function slugify(text) {
  return (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

export default function SuperAdminDashboard() {
  const { user, logout } = useAuth();
  const [overview, setOverview] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  const [createModal, setCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState({
    slug: "",
    name: "",
    address: "",
    whatsapp_phone: "",
    plan: "barrio",
    monthly_price_cop: 85000,
    trial_days: 90,
    owner_name: "",
    owner_email: "",
    owner_password: "",
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, tn, wa] = await Promise.all([
        apiRequest("/api/saas/overview"),
        apiRequest("/api/saas/tenants"),
        apiRequest("/api/saas/wa/sessions").catch(() => ({ sessions: [] })),
      ]);
      setOverview(ov);
      setTenants(tn);
      setSessions(wa.sessions || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateTenant(e) {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest("/api/saas/tenants", {
        method: "POST",
        body: {
          ...form,
          slug: slugify(form.slug || form.name),
          monthly_price_cop: Number(form.monthly_price_cop),
          trial_days: Number(form.trial_days),
        },
      });
      setCreateModal(false);
      setSlugTouched(false);
      setForm({
        slug: "",
        name: "",
        address: "",
        whatsapp_phone: "",
        plan: "barrio",
        monthly_price_cop: 85000,
        trial_days: 90,
        owner_name: "",
        owner_email: "",
        owner_password: "",
      });
      loadAll();
    } catch (err) {
      alert(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function changeStatus(tenantId, newStatus) {
    try {
      await apiRequest(`/api/saas/tenants/${tenantId}`, {
        method: "PATCH",
        body: { status: newStatus },
      });
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function restartSession(slug) {
    try {
      await apiRequest(`/api/saas/wa/sessions/${slug}/restart`, { method: "POST" });
      alert(`Socket de ${slug} reiniciado.`);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 pb-16">
      <header className="relative overflow-hidden border-b border-zinc-900">
        <CinematicBackdrop
          intervalMs={9000}
          overlayClassName="bg-gradient-to-r from-zinc-950/90 via-zinc-950/80 to-zinc-950/90"
        />
        <div className="relative z-10 mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 shadow-lg shadow-amber-500/20">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold uppercase tracking-wide leading-tight text-white">
                Torre de Control SaaS
              </h1>
              <p className="text-xs text-zinc-400">{user?.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setCreateModal(true)} className="btn-primary text-xs py-2.5 px-4">
              <Plus className="h-4 w-4" /> Nueva Barbería
            </button>
            <button
              onClick={logout}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-black/40 text-zinc-300 backdrop-blur hover:border-red-500/40 hover:text-white"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 space-y-6">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
          </div>
        ) : (
          <>
            {/* KPIs */}
            {overview && (
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="card p-4">
                  <p className="text-xs text-zinc-400">MRR Activo</p>
                  <p className="mt-1 text-xl font-extrabold text-amber-400">
                    {formatCop(overview.mrr_cop)}
                  </p>
                </div>
                <div className="card p-4">
                  <p className="text-xs text-zinc-400">GMV Procesado</p>
                  <p className="mt-1 text-xl font-extrabold text-emerald-400">
                    {formatCop(overview.gmv_cop)}
                  </p>
                </div>
                <div className="card p-4">
                  <p className="text-xs text-zinc-400">Barberías</p>
                  <p className="mt-1 text-xl font-extrabold">
                    {overview.tenants.total}{" "}
                    <span className="text-xs font-normal text-zinc-400">
                      ({overview.tenants.trial} prueba / {overview.tenants.active} pagas)
                    </span>
                  </p>
                </div>
                <div className="card p-4">
                  <p className="text-xs text-zinc-400">Citas Web / WA</p>
                  <p className="mt-1 text-xl font-extrabold">
                    {overview.traffic.web_bookings} / {overview.traffic.whatsapp_bookings}
                  </p>
                </div>
              </section>
            )}

            {/* Listado de Barberias */}
            <section className="card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm flex items-center gap-2">
                  <Store className="h-4 w-4 text-amber-400" /> Barberías Registradas ({tenants.length})
                </h2>
                <button onClick={loadAll} className="text-xs text-zinc-400 hover:text-white flex items-center gap-1">
                  <RefreshCw className="h-3.5 w-3.5" /> Actualizar
                </button>
              </div>

              <div className="divide-y divide-zinc-800/80">
                {tenants.map((t) => (
                  <div
                    key={t.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">{t.name}</span>
                        <Link
                          to={`/b/${t.slug}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 text-xs text-amber-400 hover:underline"
                        >
                          /b/{t.slug} <ExternalLink className="h-3 w-3" />
                        </Link>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            t.status === "active"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : t.status === "trial"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-red-500/15 text-red-400"
                          }`}
                        >
                          {t.status}
                        </span>
                        <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                          WA: {t.wa_status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        Plan {t.plan} ({formatCop(t.monthly_price_cop)}/mes) • Prueba hasta:{" "}
                        {formatShortDate(t.trial_ends_at)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {["trial", "active", "suspended"].map((st) => (
                        <button
                          key={st}
                          onClick={() => changeStatus(t.id, st)}
                          disabled={t.status === st}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                            t.status === st
                              ? "bg-zinc-800 text-zinc-500 cursor-default"
                              : "border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Monitor wa-gateway */}
            <section className="card p-4 space-y-3">
              <h2 className="font-bold text-sm flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" /> Sesiones Activas en wa-gateway ({sessions.length})
              </h2>
              {sessions.length === 0 ? (
                <p className="text-xs text-zinc-500">No hay sesiones levantadas en memoria aún.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sessions.map((s) => (
                    <div
                      key={s.tenantId}
                      className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-sm font-bold">{s.tenantId}</p>
                        <p className="text-xs text-zinc-400">
                          Estado: {s.status} {s.phone ? `• ${s.phone}` : ""}
                        </p>
                      </div>
                      <button
                        onClick={() => restartSession(s.tenantId)}
                        className="btn-secondary text-xs py-1.5 px-2.5"
                      >
                        Reiniciar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Modal Crear Barberia */}
      {createModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="card w-full max-w-md bg-zinc-900 p-5 space-y-4 my-8">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Registrar Nueva Barbería (90 días gratis)</h3>
              <button onClick={() => setCreateModal(false)} className="text-zinc-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTenant} className="space-y-3">
              <div className="space-y-2">
                <input
                  required
                  placeholder="Nombre comercial (ej. The Barber)"
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      name,
                      slug: slugTouched ? prev.slug : slugify(name),
                    }));
                  }}
                  className="input-field"
                />
                <div>
                  <input
                    required
                    placeholder="Enlace / código (se genera solo, ej. the-barber)"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setForm({ ...form, slug: e.target.value });
                    }}
                    className="input-field text-xs"
                  />
                  {form.slug && (
                    <p className="mt-1 text-[11px] text-zinc-400">
                      Link público: <span className="text-amber-400">/b/{slugify(form.slug)}</span>
                    </p>
                  )}
                </div>
              </div>
              <input
                placeholder="Dirección (ej. Castilla, Medellín)"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="input-field"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="WhatsApp (57300...)"
                  value={form.whatsapp_phone}
                  onChange={(e) => setForm({ ...form, whatsapp_phone: e.target.value })}
                  className="input-field"
                />
                <select
                  value={form.plan}
                  onChange={(e) => {
                    const plan = e.target.value;
                    const priceMap = { silla: 45000, barrio: 85000, estudio: 130000 };
                    setForm({ ...form, plan, monthly_price_cop: priceMap[plan] ?? 85000 });
                  }}
                  className="input-field"
                >
                  <option value="silla">Plan Silla ($45k)</option>
                  <option value="barrio">Plan Barrio ($85k)</option>
                  <option value="estudio">Plan Estudio ($130k)</option>
                </select>
              </div>
              <hr className="border-zinc-800" />
              <p className="text-xs font-semibold text-zinc-400">Cuenta del Dueño</p>
              <input
                required
                placeholder="Nombre del dueño"
                value={form.owner_name}
                onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                className="input-field"
              />
              <input
                type="email"
                required
                placeholder="Correo del dueño"
                value={form.owner_email}
                onChange={(e) => setForm({ ...form, owner_email: e.target.value })}
                className="input-field"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Contraseña inicial (min 6)"
                value={form.owner_password}
                onChange={(e) => setForm({ ...form, owner_password: e.target.value })}
                className="input-field"
              />
              <button type="submit" disabled={creating} className="btn-primary w-full">
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : "Crear Barbería"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
