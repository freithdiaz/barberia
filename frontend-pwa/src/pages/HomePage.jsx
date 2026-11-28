import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Scissors } from 'lucide-react';

export default function HomePage() {
  const [slug, setSlug] = useState('');
  const navigate = useNavigate();

  const goShop = (e) => {
    e.preventDefault();
    const clean = slug.trim().toLowerCase();
    if (clean) navigate(`/b/${clean}`);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <div className="w-full max-w-md space-y-6 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-7 text-center shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
          <Scissors className="h-8 w-8" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Barbería SaaS</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Agenda inteligente, fila virtual en vivo y asistente automático por WhatsApp para barberías de barrio.
          </p>
        </div>

        <form onSubmit={goShop} className="space-y-2.5 text-left">
          <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            ¿Eres cliente? Ingresa el código de tu barbería
          </label>
          <div className="flex gap-2">
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="ej: el-padrino"
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              className="flex items-center gap-1 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-zinc-950 hover:bg-amber-400"
            >
              Ir <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>

        <div className="border-t border-zinc-800 pt-5">
          <Link
            to="/login"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 py-3 text-sm font-semibold text-zinc-200 hover:border-amber-500/50 hover:text-amber-400"
          >
            <Lock className="h-4 w-4" />
            Acceso Barberos / Dueños / Admin
          </Link>
        </div>
      </div>
    </div>
  );
}
