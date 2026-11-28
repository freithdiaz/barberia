import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Scissors,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import CinematicBackdrop from "../components/CinematicBackdrop";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email, password);
      if (user.role === "super_admin") navigate("/saas", { replace: true });
      else if (user.role === "owner") navigate("/owner", { replace: true });
      else navigate("/barber", { replace: true });
    } catch (err) {
      setError(err.message || "Credenciales incorrectas");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-zinc-950 text-zinc-100 lg:grid lg:grid-cols-12">
      {/* Lado izquierdo: Reel cinematografico de frames en desktop (y fondo en movil) */}
      <div className="fixed inset-0 lg:static lg:col-span-7 lg:block">
        <div className="relative h-full w-full overflow-hidden">
          <CinematicBackdrop
            intervalMs={5500}
            showIndicators
            overlayClassName="bg-gradient-to-tr from-zinc-950 via-zinc-950/75 to-zinc-950/30"
          />

          {/* Contenido editorial visible en desktop */}
          <div className="relative z-10 hidden h-full flex-col justify-between p-12 lg:flex">
            <Link to="/" className="inline-flex items-center gap-3 w-fit group">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 shadow-lg shadow-amber-500/25">
                <Scissors className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-xl font-bold tracking-wider uppercase leading-none">
                  Barbería <span className="text-amber-400">SaaS</span>
                </p>
                <p className="text-[11px] text-zinc-400 tracking-wide">
                  Plataforma Profesional Multi-Sede
                </p>
              </div>
            </Link>

            <div className="max-w-lg space-y-5">
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-300 backdrop-blur-md">
                <Sparkles className="h-3.5 w-3.5" />
                Control total de tu barbería en tiempo real
              </span>
              <h2 className="font-display text-5xl font-bold uppercase leading-[1.05] tracking-tight text-white">
                Menos caos en la silla,{" "}
                <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
                  más cortes agendados
                </span>
              </h2>
              <p className="text-sm leading-relaxed text-zinc-300">
                Bot de WhatsApp 24/7, fila virtual en vivo, liquidación automática de comisiones y
                recordatorios anti-plantones trabajando mientras tú atiendes.
              </p>

              <div className="grid grid-cols-3 gap-3 pt-2">
                <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 backdrop-blur-md">
                  <p className="font-display text-2xl font-bold text-amber-400">24/7</p>
                  <p className="text-[11px] text-zinc-400">Asistente WhatsApp</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 backdrop-blur-md">
                  <p className="font-display text-2xl font-bold text-emerald-400">-70%</p>
                  <p className="text-[11px] text-zinc-400">Citas perdidas</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 backdrop-blur-md">
                  <p className="font-display text-2xl font-bold text-white">100%</p>
                  <p className="text-[11px] text-zinc-400">Caja y comisiones</p>
                </div>
              </div>
            </div>

            <p className="text-xs text-zinc-500">
              Acceso cifrado con JWT • Barbero, Dueño y Super Admin
            </p>
          </div>
        </div>
      </div>

      {/* Lado derecho: Formulario glassmorphic limpio */}
      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-10 lg:col-span-5 lg:bg-zinc-950 lg:px-10">
        <div className="w-full max-w-md animate-fade-up">
          <Link
            to="/"
            className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900/80 px-3.5 py-1.5 text-xs font-medium text-zinc-300 backdrop-blur-md transition hover:border-amber-500/40 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver al inicio
          </Link>

          <div className="glass-card p-7 sm:p-8">
            <div className="mb-7 flex flex-col items-center text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/20 to-amber-600/10 text-amber-400 border border-amber-500/30 shadow-inner">
                <Scissors className="h-7 w-7" />
              </div>
              <h1 className="font-display text-3xl font-bold uppercase tracking-wide text-white">
                Panel de Gestión
              </h1>
              <p className="mt-1.5 text-xs text-zinc-400">
                Ingresa con tu cuenta de Barbero, Dueño o Super Admin
              </p>
            </div>

            {error && (
              <div className="mb-5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Correo electrónico
                </label>
                <div className="relative flex items-center">
                  <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu@barberia.co"
                    className="input-with-icon"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Contraseña
                </label>
                <div className="relative flex items-center">
                  <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
                  <input
                    type={showPass ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="input-with-icon pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 text-zinc-400 transition hover:text-amber-400"
                    tabIndex={-1}
                    title={showPass ? "Ocultar contraseña" : "Ver contraseña"}
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full py-3.5">
                {submitting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" /> Ingresar al Panel
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
