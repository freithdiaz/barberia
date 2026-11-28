import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CalendarCheck,
  ChevronDown,
  MapPin,
  MessageCircle,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
} from "lucide-react";
import CinematicBackdrop from "../components/CinematicBackdrop";
import { apiRequest } from "../lib/api";
import { CINEMATIC_FRAMES, SERVICE_IMAGES } from "../lib/media";

function slugify(text) {
  return (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
}

export default function Landing() {
  const [query, setQuery] = useState("");
  const [shops, setShops] = useState([]);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loadingShops, setLoadingShops] = useState(true);
  const boxRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    apiRequest("/api/public/shops", { auth: false })
      .then((res) => setShops(res.shops || []))
      .catch(() => setShops([]))
      .finally(() => setLoadingShops(false));
  }, []);

  useEffect(() => {
    function handleOutside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const filteredShops = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        (s.name || "").toLowerCase().includes(q) ||
        (s.slug || "").toLowerCase().includes(q) ||
        (s.address || "").toLowerCase().includes(q)
    );
  }, [shops, query]);

  function handleSelectShop(shop) {
    setSelectedSlug(shop.slug);
    setQuery(shop.name);
    setDropdownOpen(false);
    navigate(`/b/${shop.slug}`);
  }

  function handleGoShop(e) {
    e.preventDefault();
    if (selectedSlug) {
      navigate(`/b/${selectedSlug}`);
      return;
    }
    if (filteredShops.length === 1) {
      navigate(`/b/${filteredShops[0].slug}`);
      return;
    }
    const clean = slugify(query);
    if (clean) navigate(`/b/${clean}`);
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* HERO CINEMATOGRAFICO */}
      <section className="relative min-h-[88vh] flex flex-col justify-between overflow-hidden">
        <CinematicBackdrop
          frames={CINEMATIC_FRAMES}
          intervalMs={6000}
          showIndicators
          overlayClassName="bg-gradient-to-b from-zinc-950/75 via-zinc-950/60 to-zinc-950"
        />

        {/* Navbar Glass */}
        <header className="relative z-20 border-b border-white/10 bg-zinc-950/40 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 shadow-lg shadow-amber-500/25">
                <Scissors className="h-5 w-5" />
              </div>
              <div>
                <span className="font-display text-xl font-bold uppercase tracking-wider">
                  Barbería <span className="text-amber-400">SaaS</span>
                </span>
              </div>
            </div>

            <Link to="/login" className="btn-secondary text-xs sm:text-sm py-2 px-4">
              Acceso Equipo
            </Link>
          </div>
        </header>

        {/* Hero Center */}
        <div className="relative z-20 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-16 text-center animate-fade-up">
          <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-500/15 px-4 py-1.5 text-xs font-semibold text-amber-300 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5" />
            Agenda Online • Fila Virtual en Vivo • Bot WhatsApp 24/7
          </span>

          <h1 className="font-display text-4xl font-bold uppercase leading-[1.02] tracking-tight text-white sm:text-6xl md:text-7xl">
            Tu barbería en{" "}
            <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
              piloto automático
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
            Elige tu barbería de la lista, reserva en segundos desde la app o por WhatsApp y mira la
            fila en tiempo real.
          </p>

          {/* Buscador con lista desplegable */}
          <div ref={boxRef} className="relative mt-8 w-full max-w-xl">
            <form
              onSubmit={handleGoShop}
              className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/15 bg-zinc-950/80 p-2 backdrop-blur-xl shadow-2xl sm:flex-row"
            >
              <div className="relative flex flex-1 items-center">
                <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
                <input
                  type="text"
                  value={query}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSelectedSlug("");
                    setDropdownOpen(true);
                  }}
                  placeholder={
                    loadingShops
                      ? "Cargando barberías..."
                      : shops.length
                      ? "Selecciona o busca tu barbería..."
                      : "Escribe el nombre de tu barbería..."
                  }
                  className="w-full rounded-xl bg-transparent py-3 pl-10 pr-9 text-sm text-white placeholder-zinc-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setDropdownOpen((v) => !v)}
                  className="absolute right-2.5 rounded-lg p-1 text-zinc-400 hover:text-amber-400"
                  title="Ver lista de barberías"
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
                  />
                </button>
              </div>
              <button type="submit" className="btn-primary whitespace-nowrap py-3 px-6">
                Entrar <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {/* Dropdown desplegable */}
            {dropdownOpen && (
              <div className="absolute left-0 right-0 top-full z-40 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950/95 p-1.5 text-left shadow-2xl backdrop-blur-xl">
                {loadingShops ? (
                  <p className="px-3 py-4 text-center text-xs text-zinc-400">
                    Cargando barberías disponibles...
                  </p>
                ) : filteredShops.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-zinc-400">
                    No encontramos barberías con "{query}".
                  </p>
                ) : (
                  filteredShops.map((shop) => (
                    <button
                      type="button"
                      key={shop.slug}
                      onClick={() => handleSelectShop(shop)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-zinc-800/90"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {shop.logo_url ? (
                          <img
                            src={shop.logo_url}
                            alt={shop.name}
                            className="h-9 w-9 shrink-0 rounded-xl object-cover border border-white/10"
                          />
                        ) : (
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-950"
                            style={{ backgroundColor: shop.accent_color || "#F59E0B" }}
                          >
                            <Store className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">{shop.name}</p>
                          <p className="truncate text-xs text-zinc-400 flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0 text-amber-400" />
                            {shop.address || `/b/${shop.slug}`}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300">
                        Abrir →
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <p className="mt-4 text-[11px] text-zinc-400">
            ¿Tienes barbería?{" "}
            <Link to="/login" className="text-amber-400 font-semibold hover:underline">
              Inicia sesión en tu panel
            </Link>{" "}
            • 3 meses gratis de prueba.
          </p>
        </div>
      </section>

      {/* SHOWCASE VISUAL CON IMAGENES REALES */}
      <section className="mx-auto max-w-6xl px-4 py-16 space-y-10">
        <div className="text-center max-w-2xl mx-auto">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-400">
            Experiencia de Barbería Moderna
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold uppercase sm:text-4xl">
            Todo lo que tu negocio necesita para llenar sillas
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: "Reserva Visual en 30s",
              desc: "El cliente elige servicio, barbero y hora libre desde la App o por WhatsApp.",
              img: SERVICE_IMAGES.corte,
              icon: CalendarCheck,
            },
            {
              title: "Bot WhatsApp 24/7",
              desc: "Atiende, agenda, cancela/reprograma y envía recordatorios anti-plantones.",
              img: SERVICE_IMAGES.barba,
              icon: MessageCircle,
            },
            {
              title: "Fila Virtual y Modo TV",
              desc: "Tablero en vivo para televisor del local, walk-ins y estado En Silla.",
              img: SERVICE_IMAGES.combo,
              icon: Users,
            },
            {
              title: "Caja, Gastos y CRM",
              desc: "Cuadre diario Efectivo/Nequi, comisiones, CRM de clientes y tarjeta VIP.",
              img: SERVICE_IMAGES.cejas,
              icon: ShieldCheck,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="group overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/60 transition hover:border-amber-500/40"
              >
                <div className="relative h-44 overflow-hidden">
                  <img
                    src={item.img}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-700 group-hover:scale-110"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/30 to-transparent" />
                  <div className="absolute bottom-3 left-3 flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/90 text-zinc-950 shadow-lg">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-bold text-sm text-white">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <footer className="border-t border-zinc-900 py-8 text-center text-xs text-zinc-500">
        Barbería SaaS • Diseñado para barberías modernas en Colombia
      </footer>
    </div>
  );
}
