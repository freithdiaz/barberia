import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarCheck,
  MessageCircle,
  Scissors,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  Users,
} from "lucide-react";
import CinematicBackdrop from "../components/CinematicBackdrop";
import { apiRequest } from "../lib/api";
import { CINEMATIC_FRAMES, SERVICE_IMAGES, getBarberAvatar } from "../lib/media";

export default function Landing() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [ranking, setRanking] = useState([]);
  const [totalServices, setTotalServices] = useState(0);

  // Si el cliente ya abrio o instalo la app desde el link de una barberia, ir directo a su barberia
  useEffect(() => {
    if (searchParams.get("home") === "1") return;
    const savedSlug = localStorage.getItem("barberia_home_slug");
    if (savedSlug) {
      navigate(`/b/${savedSlug}`, { replace: true });
    }
  }, [navigate, searchParams]);

  // Cargar ranking global de barberos por estrellas y servicios realizados
  useEffect(() => {
    apiRequest("/api/public/ranking/barbers?limit=12", { auth: false })
      .then((res) => {
        setRanking(res.barbers || []);
        setTotalServices(res.total_completed_services || 0);
      })
      .catch(() => {
        setRanking([]);
      });
  }, []);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* HERO CINEMATOGRAFICO */}
      <section className="relative min-h-[82vh] flex flex-col justify-between overflow-hidden">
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
            Agenda Online • Horarios en Vivo • Bot WhatsApp 24/7
          </span>

          <h1 className="font-display text-4xl font-bold uppercase leading-[1.02] tracking-tight text-white sm:text-6xl md:text-7xl">
            Tu barbería en{" "}
            <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
              piloto automático
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
            Cada barbería recibe su propia app instalable, bot de WhatsApp 24/7, tablero TV en vivo
            y control total de caja, comisiones y clientes.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/login" className="btn-primary py-3.5 px-7 text-sm">
              Ingresar al Panel de mi Barbería
            </Link>
          </div>

          <p className="mt-5 text-xs text-zinc-400">
            ¿Eres cliente? Abre el enlace o escanea el código QR que te compartió tu barbería.
          </p>
        </div>
      </section>

      {/* RANKING GLOBAL DE BARBEROS POR ESTRELLAS */}
      {ranking.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pt-16 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-400 flex items-center gap-1.5">
                <Trophy className="h-4 w-4" /> Ranking en Vivo
              </p>
              <h2 className="mt-1.5 font-display text-3xl font-bold uppercase sm:text-4xl">
                Top Barberos Mejor Calificados
              </h2>
            </div>
            {totalServices > 0 && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs font-bold text-amber-300 w-fit">
                <Scissors className="h-3.5 w-3.5" />
                {totalServices} servicios completados en la red
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ranking.map((b, idx) => {
              const medalColor =
                idx === 0
                  ? "bg-amber-400 text-zinc-950"
                  : idx === 1
                  ? "bg-zinc-300 text-zinc-950"
                  : idx === 2
                  ? "bg-amber-700 text-white"
                  : "bg-zinc-800 text-zinc-300";

              return (
                <div
                  key={b.barber_id}
                  className={`rounded-2xl border p-4 transition flex items-center gap-3.5 ${
                    idx === 0
                      ? "border-amber-400/50 bg-gradient-to-br from-amber-500/15 via-zinc-900/90 to-zinc-900/90 shadow-lg shadow-amber-500/10"
                      : "border-zinc-800/90 bg-zinc-900/60 hover:border-zinc-700"
                  }`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={getBarberAvatar(b, idx)}
                      alt={b.name}
                      loading="lazy"
                      className="h-14 w-14 rounded-full object-cover border-2 border-white/15"
                    />
                    <span
                      className={`absolute -top-1.5 -left-1.5 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold shadow ${medalColor}`}
                    >
                      #{idx + 1}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-white truncate">{b.name}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {b.shop_name}
                      {b.specialty ? ` • ${b.specialty}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 font-bold text-amber-300">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        {b.reviews_count > 0 ? b.rating_avg.toFixed(1) : "Nuevo"}
                        {b.reviews_count > 0 && (
                          <span className="text-[10px] font-medium text-amber-200/80">
                            ({b.reviews_count})
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-800/90 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">
                        <Scissors className="h-3 w-3 text-zinc-400" />
                        {b.completed_services_count}{" "}
                        {b.completed_services_count === 1 ? "servicio" : "servicios"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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
              title: "Modo TV en Vivo",
              desc: "Tablero en vivo para televisor del local con próximas citas y estado En Silla.",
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
