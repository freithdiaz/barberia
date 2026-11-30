import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  Flame,
  Loader2,
  MapPin,
  MessageCircle,
  Scissors,
  Sparkles,
  Star,
  Store,
  Trash2,
  Trophy,
  Users,
  X,
  ZoomIn,
} from "lucide-react";
import { apiRequest, getWsUrl } from "../lib/api";
import { formatCop, todayIsoDate } from "../lib/format";
import { getBarberAvatar, getServiceImage } from "../lib/media";
import CinematicBackdrop from "../components/CinematicBackdrop";

const GLOBAL_PROFILE_KEY = "barberia_client_profile";

function loadGlobalClientProfile(slug) {
  try {
    const raw = localStorage.getItem(GLOBAL_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: parsed?.name || "",
        phone: parsed?.phone || "",
      };
    }
  } catch {
    // ignore
  }
  const legacyPhone = localStorage.getItem(`barberia_client_phone_${slug}`) || "";
  return { name: "", phone: legacyPhone };
}

function saveGlobalClientProfile(name, phone) {
  const cleanPhone = (phone || "").replace(/\D/g, "");
  const cleanName = (name || "").trim();
  if (!cleanPhone && !cleanName) return;
  try {
    const prev = JSON.parse(localStorage.getItem(GLOBAL_PROFILE_KEY) || "{}");
    localStorage.setItem(
      GLOBAL_PROFILE_KEY,
      JSON.stringify({
        name: cleanName || prev.name || "",
        phone: cleanPhone || prev.phone || "",
      })
    );
  } catch {
    // ignore
  }
}

export default function PublicShop() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [wsConnected, setWsConnected] = useState(false);

  const [tab, setTab] = useState("book"); // book | promos | loyalty

  // Banner Instalar PWA (usa captura global de main.jsx para no perder el evento en movil)
  const [installPrompt, setInstallPrompt] = useState(() => window.__deferredPwaPrompt || null);
  const [installDismissed, setInstallDismissed] = useState(false);

  // Perfil global del cliente (compartido entre barberias sin mostrar caja superior)
  const initialProfile = loadGlobalClientProfile(slug);
  const [customerPhone, setCustomerPhone] = useState(initialProfile.phone);
  const [customerName, setCustomerName] = useState(initialProfile.name);
  const [customerProfile, setCustomerProfile] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  // Estado de reserva
  const [selectedService, setSelectedService] = useState(null);
  const [selectedStyle, setSelectedStyle] = useState(null);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [selectedBarber, setSelectedBarber] = useState(null);
  const [targetDate, setTargetDate] = useState(todayIsoDate());
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [setFavorite, setSetFavorite] = useState(true);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingResult, setBookingResult] = useState(null);
  const [bookingError, setBookingError] = useState("");

  // Modal otras barberias cercanas con turno disponible
  const [nearbyModal, setNearbyModal] = useState(false);
  const [nearbyShops, setNearbyShops] = useState([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyGeoStatus, setNearbyGeoStatus] = useState("");

  // Tarjeta de fidelidad
  const [loyaltyPhone, setLoyaltyPhone] = useState(initialProfile.phone);
  const [loyaltyData, setLoyaltyData] = useState(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);

  // Modal calificacion de servicio finalizado (1 a 5 estrellas)
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewDone, setReviewDone] = useState(false);
  const [reviewError, setReviewError] = useState("");

  // Guardar esta barberia como inicio de la PWA del cliente
  useEffect(() => {
    if (slug) {
      localStorage.setItem("barberia_home_slug", slug);
    }
  }, [slug]);

  // Escuchar evento global de instalacion PWA
  useEffect(() => {
    if (window.__deferredPwaPrompt) {
      setInstallPrompt(window.__deferredPwaPrompt);
    }
    function onReady() {
      if (window.__deferredPwaPrompt) {
        setInstallPrompt(window.__deferredPwaPrompt);
      }
    }
    window.addEventListener("pwa-prompt-ready", onReady);
    return () => window.removeEventListener("pwa-prompt-ready", onReady);
  }, []);

  async function handleInstallPwa() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") {
      window.__deferredPwaPrompt = null;
      setInstallPrompt(null);
    }
  }

  // Consulta silenciosa del cliente en esta barberia (citas proximas, sellos y barbero favorito)
  const lookupCustomer = useCallback(
    async (phoneVal, shopBarbers = null) => {
      const clean = (phoneVal || "").replace(/\D/g, "");
      if (clean.length < 7) {
        setCustomerProfile(null);
        return;
      }
      try {
        const res = await apiRequest(
          `/api/public/${slug}/customer/${encodeURIComponent(clean)}`,
          { auth: false }
        );
        setCustomerProfile(res);
        if (res.found && res.customer_name) {
          setCustomerName((prev) => prev || res.customer_name);
          setLoyaltyPhone((prev) => prev || clean);
          saveGlobalClientProfile(res.customer_name, clean);
          setLoyaltyData({
            found: true,
            customer_name: res.customer_name,
            loyalty_stamps: res.loyalty_stamps,
            target_cuts: res.target_cuts,
          });
          const list = shopBarbers || data?.barbers || [];
          if (res.favorite_barber_id && list.length) {
            const fav = list.find((b) => b.id === res.favorite_barber_id);
            if (fav) setSelectedBarber(fav);
          }
        }
      } catch {
        setCustomerProfile(null);
      }
    },
    [slug, data?.barbers]
  );

  // Cargar barberia y precargar perfil global del cliente al cambiar de slug
  useEffect(() => {
    setLoading(true);
    setError("");
    setBookingResult(null);
    setSelectedSlot("");

    const prof = loadGlobalClientProfile(slug);
    setCustomerName(prof.name);
    setCustomerPhone(prof.phone);
    setLoyaltyPhone(prof.phone);

    apiRequest(`/api/public/${slug}`, { auth: false })
      .then((res) => {
        setData(res);
        setSelectedService(res.services?.[0] || null);
        setSelectedBarber(res.barbers?.[0] || null);
        if (prof.phone) {
          lookupCustomer(prof.phone, res.barbers);
        }
      })
      .catch((err) => setError(err.message || "No se pudo cargar esta barbería"))
      .finally(() => setLoading(false));
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // WebSocket en vivo para estado En Silla
  useEffect(() => {
    if (!slug) return;
    let ws;
    let pingTimer;
    try {
      ws = new WebSocket(getWsUrl(slug));
      ws.onopen = () => {
        setWsConnected(true);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, 25000);
      };
      ws.onclose = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.event === "barber.busy_changed") {
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    barbers: prev.barbers.map((b) =>
                      b.id === msg.data.barber_id
                        ? { ...b, is_busy: msg.data.is_busy, busy_message: msg.data.busy_message }
                        : b
                    ),
                  }
                : prev
            );
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore
    }
    return () => {
      if (pingTimer) clearInterval(pingTimer);
      if (ws) ws.close();
    };
  }, [slug]);

  // Cargar franjas horarias cuando cambia barbero, servicio o fecha
  useEffect(() => {
    if (!selectedBarber || !targetDate) return;
    setLoadingSlots(true);
    setSelectedSlot("");
    const params = new URLSearchParams({
      barber_id: String(selectedBarber.id),
      target_date: targetDate,
    });
    if (selectedService) params.set("service_id", String(selectedService.id));

    apiRequest(`/api/public/${slug}/slots?${params.toString()}`, { auth: false })
      .then((res) => setSlots(res.slots || []))
      .catch(() => setSlots([]))
      .finally(() => setLoadingSlots(false));
  }, [slug, selectedBarber, selectedService, targetDate]);

  async function fetchNearbyShops(lat = null, lng = null) {
    setNearbyLoading(true);
    try {
      const params = new URLSearchParams({
        exclude_slug: slug,
        target_date: targetDate,
      });
      if (lat !== null && lng !== null) {
        params.set("lat", String(lat));
        params.set("lng", String(lng));
      }
      const res = await apiRequest(`/api/public/nearby?${params.toString()}`, { auth: false });
      setNearbyShops(res.shops || []);
    } catch {
      setNearbyShops([]);
    } finally {
      setNearbyLoading(false);
    }
  }

  function handleOpenNearby() {
    setNearbyModal(true);
    setNearbyGeoStatus("Buscando barberías cercanas con turno...");
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setNearbyGeoStatus("Ordenadas por cercanía y disponibilidad");
          fetchNearbyShops(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          setNearbyGeoStatus("Mostrando otras barberías con turnos disponibles");
          fetchNearbyShops(null, null);
        },
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
      );
    } else {
      setNearbyGeoStatus("Mostrando otras barberías con turnos disponibles");
      fetchNearbyShops(null, null);
    }
  }

  function handleSwitchToShop(targetSlug) {
    // Persistir datos actuales del cliente para llevarlos listos a la otra barberia
    saveGlobalClientProfile(customerName, customerPhone);
    setNearbyModal(false);
    navigate(`/b/${targetSlug}`);
  }

  async function handleBook(e) {
    e.preventDefault();
    if (!selectedService || !selectedBarber || !selectedSlot) return;
    setBookingError("");
    setBookingBusy(true);
    try {
      saveGlobalClientProfile(customerName, customerPhone);
      const res = await apiRequest(`/api/public/${slug}/bookings`, {
        method: "POST",
        auth: false,
        body: {
          barber_id: selectedBarber.id,
          service_id: selectedService.id,
          scheduled_at: `${targetDate}T${selectedSlot}:00`,
          customer_name: customerName,
          customer_phone: customerPhone,
          set_favorite_barber: setFavorite,
          notes: selectedStyle ? `Estilo: ${selectedStyle.name}` : null,
        },
      });
      setBookingResult(res);
      lookupCustomer(customerPhone);
    } catch (err) {
      setBookingError(err.message || "No se pudo agendar la cita");
    } finally {
      setBookingBusy(false);
    }
  }

  async function handleCancelUpcoming(apptId) {
    if (!window.confirm("¿Seguro que deseas cancelar esta cita?")) return;
    setCancellingId(apptId);
    try {
      await apiRequest(`/api/public/${slug}/bookings/${apptId}/cancel`, {
        method: "POST",
        auth: false,
        body: { customer_phone: customerPhone },
      });
      await lookupCustomer(customerPhone);
    } catch (err) {
      alert(err.message || "No se pudo cancelar la cita");
    } finally {
      setCancellingId(null);
    }
  }

  async function handleCheckLoyalty(e) {
    e.preventDefault();
    if (!loyaltyPhone.trim()) return;
    setLoyaltyLoading(true);
    try {
      const res = await apiRequest(
        `/api/public/${slug}/loyalty/${encodeURIComponent(loyaltyPhone.trim())}`,
        { auth: false }
      );
      setLoyaltyData(res);
      if (res.found) {
        saveGlobalClientProfile(res.customer_name, loyaltyPhone.trim());
      }
    } catch {
      setLoyaltyData(null);
    } finally {
      setLoyaltyLoading(false);
    }
  }

  // Abrir modal de calificacion si viene ?rate=<appointment_id> desde WhatsApp
  useEffect(() => {
    const rateId = searchParams.get("rate");
    if (!rateId || !slug) return;
    apiRequest(`/api/public/${slug}/reviews/appointment/${encodeURIComponent(rateId)}`, {
      auth: false,
    })
      .then((res) => {
        if (!res.already_rated) {
          setReviewTarget(res);
          setReviewRating(5);
          setReviewComment("");
          setReviewDone(false);
          setReviewError("");
        }
      })
      .catch(() => {
        // Si ya no existe o no esta completado, ignorar silenciosamente
      });
  }, [slug, searchParams]);

  async function handleSubmitReview(e) {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewBusy(true);
    setReviewError("");
    try {
      await apiRequest(`/api/public/${slug}/reviews`, {
        method: "POST",
        auth: false,
        body: {
          appointment_id: reviewTarget.appointment_id,
          rating: reviewRating,
          comment: reviewComment.trim() || null,
          customer_phone: customerPhone || null,
        },
      });
      setReviewDone(true);
      if (searchParams.get("rate")) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("rate");
        setSearchParams(nextParams, { replace: true });
      }
      // Recargar datos de la barberia para actualizar estrellas y mejor barbero
      const updated = await apiRequest(`/api/public/${slug}`, { auth: false });
      setData(updated);
      if (customerPhone) {
        lookupCustomer(customerPhone, updated.barbers);
      }
    } catch (err) {
      setReviewError(err.message || "No se pudo guardar tu calificación");
    } finally {
      setReviewBusy(false);
    }
  }

  const shop = data?.shop;
  const topBarber = data?.top_barber;
  const barbers = data?.barbers || [];
  const services = data?.services || [];
  const styles = data?.styles || [];
  const promotions = data?.promotions || [];

  // Filtrar estilos de corte aplicables al servicio elegido
  const availableStyles = useMemo(() => {
    if (!selectedService || !styles.length) return [];
    const srvName = (selectedService.name || "").toLowerCase();
    const isHaircutService =
      selectedService.is_combo ||
      /(corte|fade|combo|cabello|pelo|barber|degradado|taper|mullet)/i.test(srvName);
    return styles.filter((st) => {
      if (st.service_id) return st.service_id === selectedService.id;
      return isHaircutService;
    });
  }, [selectedService, styles]);

  useEffect(() => {
    if (selectedStyle && !availableStyles.some((st) => st.id === selectedStyle.id)) {
      setSelectedStyle(null);
    }
  }, [availableStyles, selectedStyle]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-zinc-950 px-4 text-center">
        <Scissors className="h-10 w-10 text-zinc-600 mb-3" />
        <h1 className="font-display text-2xl font-bold uppercase">Barbería no disponible</h1>
        <p className="mt-1 text-sm text-zinc-400">{error}</p>
        <Link to="/?home=1" className="btn-secondary mt-5">
          Volver al inicio
        </Link>
      </div>
    );
  }

  const accent = shop.accent_color || "#F59E0B";
  const shopWaDigits = (shop.wa_connected_phone || shop.whatsapp_phone || "").replace(/\D/g, "");
  const waBookingHref = shopWaDigits
    ? `https://wa.me/${shopWaDigits}?text=${encodeURIComponent(
        selectedService && selectedBarber && selectedSlot
          ? `Hola! Soy ${customerName || "cliente"}, quiero agendar ${selectedService.name}${
              selectedStyle ? ` (${selectedStyle.name})` : ""
            } con ${selectedBarber.name} el ${targetDate} a las ${selectedSlot}.`
          : "Hola"
      )}`
    : null;

  return (
    <div className="min-h-screen bg-zinc-950 pb-20 overflow-x-hidden">
      {/* HERO CINEMATOGRAFICO RESPONSIVO (Movil + Escritorio) */}
      <header className="relative h-64 sm:h-72 lg:h-80 overflow-hidden border-b border-zinc-900">
        <CinematicBackdrop
          intervalMs={7000}
          showIndicators
          overlayClassName="bg-gradient-to-b from-zinc-950/50 via-zinc-950/65 to-zinc-950"
        />

        <div className="relative z-10 mx-auto flex h-full max-w-6xl flex-col justify-between px-4 sm:px-6 lg:px-8 py-5">
          {/* Top bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1 text-xs font-semibold text-zinc-200 backdrop-blur-md">
                <span
                  className={`h-2 w-2 rounded-full ${
                    wsConnected ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"
                  }`}
                />
                Abierto {shop.open_hour}:00 – {shop.close_hour}:00
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-3 py-1 text-xs text-zinc-300 backdrop-blur-md">
                <Users className="h-3.5 w-3.5 text-amber-400" />
                {barbers.length} barbero(s) activos
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenNearby}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 backdrop-blur-md transition hover:bg-amber-500/25"
                title="Ver otras barberías cerca con turno disponible"
              >
                <Compass className="h-4 w-4" />
                <span className="hidden sm:inline">Barberías cerca</span>
              </button>

              {shop.google_maps_url && (
                <a
                  href={shop.google_maps_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs font-semibold text-zinc-200 backdrop-blur-md transition hover:border-amber-400/50 hover:text-white"
                  title="Cómo llegar"
                >
                  <MapPin className="h-4 w-4 text-amber-400" />
                  <span className="hidden sm:inline">Cómo llegar</span>
                </a>
              )}
              {waBookingHref && (
                <a
                  href={waBookingHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 backdrop-blur-md transition hover:bg-emerald-500/30"
                  title="Agendar por WhatsApp"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span className="hidden sm:inline">WhatsApp</span>
                </a>
              )}
              <Link
                to="/login"
                className="hidden md:inline-flex items-center rounded-xl border border-white/15 bg-black/50 px-3.5 py-2 text-xs font-semibold text-zinc-200 backdrop-blur-md transition hover:border-amber-400/40 hover:text-white"
              >
                Acceso Equipo
              </Link>
            </div>
          </div>

          {/* Identidad de la barberia */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2">
            <div className="flex items-end gap-4 min-w-0">
              {shop.logo_url ? (
                <img
                  src={shop.logo_url}
                  alt={shop.name}
                  className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-cover border-2 border-white/20 shadow-xl shrink-0"
                />
              ) : (
                <div
                  className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-2xl text-zinc-950 font-bold shadow-xl border border-white/20"
                  style={{ backgroundColor: accent }}
                >
                  <Scissors className="h-8 w-8" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate font-display text-3xl sm:text-5xl font-bold uppercase tracking-wide text-white leading-none">
                  {shop.name}
                </h1>
                {shop.address && (
                  <p className="mt-2 truncate text-xs sm:text-sm text-zinc-300 flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 shrink-0 text-amber-400" /> {shop.address}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-5 relative z-20 space-y-5">
        {/* Proximas citas del cliente (solo se muestra si tiene citas activas) */}
        {customerProfile?.upcoming_appointments?.length > 0 && (
          <section className="card p-4 border-amber-500/30 bg-amber-500/5 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Tus próximas citas en {shop.name}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {customerProfile.upcoming_appointments.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">
                      {a.service_name} • {a.barber_name}
                    </p>
                    <p className="text-zinc-400">
                      {new Date(a.scheduled_at).toLocaleString("es-CO", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCancelUpcoming(a.id)}
                    disabled={cancellingId === a.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-bold text-red-300 hover:bg-red-500/20 shrink-0"
                  >
                    {cancellingId === a.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                    Cancelar
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Aviso si el cliente tiene un servicio recien terminado sin calificar */}
        {customerProfile?.pending_review && !reviewTarget && (
          <section className="card p-3.5 border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-zinc-900/90 to-zinc-900/90 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0" />
                ¿Cómo te fue con {customerProfile.pending_review.barber_name}?
              </p>
              <p className="text-[11px] text-zinc-300 truncate mt-0.5">
                Califica tu {customerProfile.pending_review.service_name} con estrellas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReviewTarget(customerProfile.pending_review);
                setReviewRating(5);
                setReviewComment("");
                setReviewDone(false);
                setReviewError("");
              }}
              className="btn-primary py-2 px-3 text-xs shrink-0"
              style={{ background: accent, color: "#09090b" }}
            >
              Calificar
            </button>
          </section>
        )}

        {/* Barbero mejor calificado de esta barberia */}
        {topBarber && (
          <section className="card p-4 border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-zinc-900/80 to-zinc-900/80">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <img
                    src={getBarberAvatar(topBarber, 0)}
                    alt={topBarber.name}
                    className="h-12 w-12 rounded-full object-cover border-2 border-amber-400/60"
                  />
                  <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-zinc-950 shadow">
                    <Trophy className="h-3 w-3" />
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                    Mejor calificado en {shop.name}
                  </p>
                  <p className="text-sm sm:text-base font-bold text-white truncate">
                    {topBarber.name}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {topBarber.reviews_count > 0
                        ? `${topBarber.rating_avg.toFixed(1)} (${topBarber.reviews_count})`
                        : "Sin reseñas"}
                    </span>
                    <span className="text-zinc-500">•</span>
                    <span className="text-zinc-300 font-medium">
                      {topBarber.completed_services_count}{" "}
                      {topBarber.completed_services_count === 1 ? "servicio" : "servicios"}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const found = barbers.find((b) => b.id === topBarber.id);
                  if (found) setSelectedBarber(found);
                  setTab("book");
                }}
                className="btn-secondary py-2 px-3 text-xs shrink-0 hidden sm:inline-flex"
              >
                Elegir barbero
              </button>
            </div>
          </section>
        )}

        {/* Navegacion Tabs */}
        <div className="grid grid-cols-3 sm:inline-grid sm:grid-cols-3 gap-1.5 rounded-2xl bg-zinc-900/90 p-1.5 border border-zinc-800/80">
          {[
            { id: "book", label: "Agendar Cita", icon: Calendar },
            { id: "promos", label: `Promos (${promotions.length})`, icon: Flame },
            { id: "loyalty", label: "Mis Sellos", icon: Award },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition ${
                  active ? "bg-zinc-800 text-white shadow" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-4 w-4" /> {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: AGENDAR CITA (2 columnas en escritorio, 1 en celular) */}
        {tab === "book" && (
          <>
            {bookingResult ? (
              <div className="glass-card mx-auto max-w-lg p-7 text-center space-y-4 animate-fade-up">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30">
                  <CheckCircle2 className="h-9 w-9 text-emerald-400" />
                </div>
                <h2 className="font-display text-3xl font-bold uppercase">¡Cita Confirmada!</h2>
                <p className="text-sm text-zinc-300">
                  Te esperamos con <strong>{bookingResult.barber_name}</strong> para{" "}
                  <strong>{bookingResult.service_name}</strong>.
                </p>
                <div className="rounded-2xl bg-zinc-950/90 border border-zinc-800 p-4 text-xs sm:text-sm space-y-2">
                  {bookingResult.notes && (
                    <p className="text-zinc-400">
                      Corte elegido:{" "}
                      <span className="text-amber-300 font-semibold">{bookingResult.notes}</span>
                    </p>
                  )}
                  <p className="text-zinc-400">
                    Fecha y hora:{" "}
                    <span className="text-zinc-100 font-semibold">
                      {new Date(bookingResult.scheduled_at).toLocaleString("es-CO", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </p>
                  <p className="text-zinc-400">
                    Valor:{" "}
                    <span className="text-amber-400 font-bold">
                      {formatCop(bookingResult.price_cop)}
                    </span>
                  </p>
                  <p className="text-zinc-400">
                    Sellos acumulados:{" "}
                    <span className="text-zinc-100 font-semibold">
                      {bookingResult.loyalty_stamps} / {bookingResult.loyalty_target_cuts}
                    </span>
                  </p>
                </div>
                <button
                  onClick={() => {
                    setBookingResult(null);
                    setSelectedSlot("");
                  }}
                  className="btn-secondary w-full mt-2"
                >
                  Agendar otra cita
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleBook}
                className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start"
              >
                {/* COLUMNA IZQUIERDA (7/12): Servicios + Barberos */}
                <div className="space-y-5 lg:col-span-7">
                  {/* Paso 1: Servicios con imagenes */}
                  <div className="card p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-widest text-amber-400">
                        1. Elige tu servicio
                      </h2>
                      <span className="text-xs text-zinc-500">{services.length} disponibles</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {services.map((s) => {
                        const chosen = selectedService?.id === s.id;
                        const imgSrc = getServiceImage(s);
                        return (
                          <div
                            key={s.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedService(s)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedService(s);
                              }
                            }}
                            className={`group w-full text-left rounded-2xl border p-3 transition flex items-center gap-3 cursor-pointer ${
                              chosen
                                ? "border-amber-500 bg-amber-500/10 shadow-md shadow-amber-500/10"
                                : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
                            }`}
                          >
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewPhoto({
                                  url: imgSrc,
                                  title: s.name,
                                  description: s.description || `${s.duration_min} min • ${formatCop(s.price_cop)}`,
                                  service: s,
                                });
                              }}
                              className="relative h-16 w-16 shrink-0 rounded-xl overflow-hidden border border-white/10"
                              title="Ver imagen grande"
                            >
                              <img
                                src={imgSrc}
                                alt={s.name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                              <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-md bg-black/70 text-white">
                                <ZoomIn className="h-3 w-3" />
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-sm font-bold text-white truncate">
                                  {s.name}
                                </span>
                                {s.is_combo && (
                                  <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                    COMBO
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-zinc-400 mt-0.5 line-clamp-1">
                                {s.duration_min} min {s.description ? `• ${s.description}` : ""}
                              </p>
                              <p className="mt-1 text-sm font-extrabold text-amber-400">
                                {formatCop(s.price_cop)}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Sub-menu visual de estilos de corte disponibles para este servicio */}
                    {availableStyles.length > 0 && (
                      <div className="pt-3 mt-2 border-t border-zinc-800/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                              Estilos de corte disponibles (opcional)
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              Toca un estilo para elegirlo o pulsa la lupa para verlo en grande.
                            </p>
                          </div>
                          {selectedStyle && (
                            <button
                              type="button"
                              onClick={() => setSelectedStyle(null)}
                              className="text-[11px] text-zinc-400 hover:text-white shrink-0"
                            >
                              Quitar
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {availableStyles.map((st) => {
                            const isPicked = selectedStyle?.id === st.id;
                            const stImg = st.image_url || getServiceImage(selectedService);
                            return (
                              <div
                                key={st.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => setSelectedStyle(isPicked ? null : st)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedStyle(isPicked ? null : st);
                                  }
                                }}
                                className={`group relative overflow-hidden rounded-2xl border transition cursor-pointer ${
                                  isPicked
                                    ? "border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50"
                                    : "border-zinc-800 bg-zinc-950/80 hover:border-zinc-700"
                                }`}
                              >
                                <div className="relative h-28 w-full overflow-hidden bg-zinc-900">
                                  <img
                                    src={stImg}
                                    alt={st.name}
                                    loading="lazy"
                                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewPhoto({
                                        url: stImg,
                                        title: st.name,
                                        description: st.description,
                                        style: st,
                                      });
                                    }}
                                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur hover:bg-amber-500 hover:text-zinc-950 transition"
                                    title="Ver corte en grande"
                                  >
                                    <ZoomIn className="h-3.5 w-3.5" />
                                  </button>
                                  {isPicked && (
                                    <span className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-zinc-950 shadow">
                                      <Check className="h-3.5 w-3.5" />
                                    </span>
                                  )}
                                </div>
                                <div className="p-2.5">
                                  <p className="text-xs font-bold text-white truncate">{st.name}</p>
                                  {st.description && (
                                    <p className="text-[10px] text-zinc-400 line-clamp-1 mt-0.5">
                                      {st.description}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Paso 2: Barberos con retrato */}
                  <div className="card p-4 sm:p-5 space-y-3.5">
                    <h2 className="text-xs font-bold uppercase tracking-widest text-amber-400">
                      2. Elige tu barbero
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {barbers.map((b, idx) => {
                        const chosen = selectedBarber?.id === b.id;
                        return (
                          <button
                            type="button"
                            key={b.id}
                            onClick={() => setSelectedBarber(b)}
                            className={`rounded-2xl border p-3 text-left transition flex items-center gap-3 ${
                              chosen
                                ? "border-amber-500 bg-amber-500/10 shadow-md shadow-amber-500/10"
                                : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
                            }`}
                          >
                            <div className="relative shrink-0">
                              <img
                                src={getBarberAvatar(b, idx)}
                                alt={b.name}
                                loading="lazy"
                                className="h-12 w-12 rounded-full object-cover border border-white/15"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-zinc-950 ${
                                  b.is_busy ? "bg-red-500" : "bg-emerald-400"
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm text-white truncate">{b.name}</p>
                              <p
                                className={`text-[11px] font-semibold ${
                                  b.is_busy ? "text-red-300" : "text-emerald-300"
                                }`}
                              >
                                {b.is_busy ? "En silla" : "Disponible"}
                              </p>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                                <span className="inline-flex items-center gap-0.5 font-bold text-amber-300">
                                  <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                                  {b.reviews_count > 0 ? b.rating_avg.toFixed(1) : "Nuevo"}
                                </span>
                                <span>•</span>
                                <span className="truncate">
                                  {b.completed_services_count || 0} serv.
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* COLUMNA DERECHA (5/12 STICKY): Fecha/Hora + Resumen + Confirmar App o WhatsApp */}
                <div className="space-y-5 lg:col-span-5 lg:sticky lg:top-6">
                  {/* Paso 3: Fecha y Horario */}
                  <div className="card p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-bold uppercase tracking-widest text-amber-400">
                        3. Día y hora
                      </h2>
                      <input
                        type="date"
                        value={targetDate}
                        min={todayIsoDate()}
                        onChange={(e) => setTargetDate(e.target.value)}
                        className="rounded-xl border border-zinc-800 bg-[#111114] px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    {loadingSlots ? (
                      <div className="py-6 flex justify-center">
                        <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                      </div>
                    ) : slots.length === 0 ? (
                      <div className="space-y-3 py-2">
                        <p className="text-xs text-zinc-400">
                          No hay horarios disponibles para esta fecha (día cerrado o agenda llena).
                        </p>
                        <button
                          type="button"
                          onClick={handleOpenNearby}
                          className="btn-secondary w-full py-2.5 text-xs border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
                        >
                          <Compass className="h-4 w-4" /> Ver otras barberías cerca con turno
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-2">
                        {slots.map((slot) => (
                          <button
                            type="button"
                            key={slot}
                            onClick={() => setSelectedSlot(slot)}
                            className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                              selectedSlot === slot
                                ? "border-amber-400 bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20"
                                : "border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-zinc-700"
                            }`}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Paso 4: Resumen + Datos cliente + Botones App / WhatsApp */}
                  <div className="glass-card p-4 sm:p-5 space-y-3.5">
                    <h2 className="text-xs font-bold uppercase tracking-widest text-amber-400">
                      4. Confirmar (App o WhatsApp)
                    </h2>

                    {selectedService && selectedBarber && (
                      <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {selectedService.name}
                            {selectedStyle ? ` • ${selectedStyle.name}` : ""}
                          </p>
                          <p className="text-zinc-400 truncate">
                            Con {selectedBarber.name} • {targetDate}{" "}
                            {selectedSlot ? `a las ${selectedSlot}` : "(elige hora)"}
                          </p>
                        </div>
                        <span className="font-extrabold text-amber-400 shrink-0">
                          {formatCop(selectedService.price_cop)}
                        </span>
                      </div>
                    )}

                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Tu nombre"
                      className="input-field"
                    />
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      onBlur={() => {
                        saveGlobalClientProfile(customerName, customerPhone);
                        lookupCustomer(customerPhone);
                      }}
                      placeholder="WhatsApp (ej. 3001234567)"
                      className="input-field"
                    />
                    <label className="flex items-center gap-2 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={setFavorite}
                        onChange={(e) => setSetFavorite(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-900 accent-amber-500"
                      />
                      Guardar como mi barbero favorito
                    </label>

                    {bookingError && <p className="text-xs text-red-400">{bookingError}</p>}

                    <div className="space-y-2 pt-1">
                      <button
                        type="submit"
                        disabled={bookingBusy || !selectedSlot}
                        className="btn-primary w-full py-3.5"
                        style={{ background: accent, color: "#09090b" }}
                      >
                        {bookingBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <Clock className="h-4 w-4" /> Confirmar en la App{" "}
                            {selectedSlot ? `(${selectedSlot})` : ""}
                          </>
                        )}
                      </button>

                      {waBookingHref && (
                        <a
                          href={waBookingHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25"
                        >
                          <MessageCircle className="h-4 w-4" /> O pedir cita por WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </form>
            )}
          </>
        )}

        {/* TAB 2: PROMOS */}
        {tab === "promos" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {promotions.length === 0 ? (
              <div className="card p-8 text-center text-sm text-zinc-400 sm:col-span-2 lg:col-span-3">
                No hay promociones activas en este momento.
              </div>
            ) : (
              promotions.map((p) => (
                <div
                  key={p.id}
                  className="card p-5 border-l-4 border-l-amber-500 bg-gradient-to-br from-amber-500/10 via-zinc-900/80 to-zinc-900/80 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-base text-white">{p.title}</h3>
                      {p.discount_text && (
                        <span className="rounded-lg bg-amber-500 px-2.5 py-0.5 text-xs font-extrabold text-zinc-950 shrink-0">
                          {p.discount_text}
                        </span>
                      )}
                    </div>
                    {p.description && (
                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">{p.description}</p>
                    )}
                  </div>
                  <button
                    onClick={() => setTab("book")}
                    className="mt-4 btn-secondary w-full py-2 text-xs"
                  >
                    Aprovechar y agendar
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: TARJETA VIP DE SELLOS */}
        {tab === "loyalty" && (
          <div className="card mx-auto max-w-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
                  Tarjeta VIP de Sellos
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Completa {shop.loyalty_target_cuts} cortes y recibe tu beneficio en {shop.name}.
                </p>
              </div>
              <Sparkles className="h-6 w-6 text-amber-400" />
            </div>

            <form onSubmit={handleCheckLoyalty} className="flex gap-2">
              <input
                type="tel"
                required
                value={loyaltyPhone}
                onChange={(e) => setLoyaltyPhone(e.target.value)}
                placeholder="Tu número WhatsApp"
                className="input-field flex-1"
              />
              <button type="submit" disabled={loyaltyLoading} className="btn-primary px-5">
                {loyaltyLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ver"}
              </button>
            </form>

            {loyaltyData && (
              <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-zinc-900 via-zinc-950 to-amber-950/30 p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">
                      Miembro {shop.name}
                    </p>
                    <p className="text-base font-bold text-white">
                      {loyaltyData.found ? loyaltyData.customer_name : "Cliente nuevo"}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-extrabold text-amber-300">
                    {loyaltyData.loyalty_stamps} / {loyaltyData.target_cuts}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2.5">
                  {Array.from({ length: loyaltyData.target_cuts }).map((_, idx) => {
                    const mod = loyaltyData.loyalty_stamps % loyaltyData.target_cuts;
                    const activeCount =
                      loyaltyData.loyalty_stamps > 0 && mod === 0 ? loyaltyData.target_cuts : mod;
                    const filled = idx < activeCount;
                    return (
                      <div
                        key={idx}
                        className={`flex h-12 items-center justify-center rounded-xl border text-sm font-bold transition ${
                          filled
                            ? "border-amber-400 bg-amber-500/20 text-amber-300 shadow-inner"
                            : "border-zinc-800 bg-zinc-950/70 text-zinc-600"
                        }`}
                      >
                        {filled ? "✂️" : idx + 1}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Pie con acceso rapido a otras barberias cercanas en movil */}
        <footer className="pt-4 flex flex-col items-center gap-3 text-center">
          <button
            type="button"
            onClick={handleOpenNearby}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-amber-500/40 hover:text-amber-300 transition"
          >
            <Compass className="h-3.5 w-3.5 text-amber-400" />
            ¿Necesitas turno ya? Ver otras barberías cerca
          </button>
          <Link to="/login" className="text-xs text-zinc-500 hover:text-amber-400 transition md:hidden">
            ¿Eres barbero o dueño? Ingresar al panel
          </Link>
        </footer>
      </main>

      {/* Modal Otras Barberias Cercanas */}
      {nearbyModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="glass-card w-full max-w-md max-h-[85vh] flex flex-col p-5 space-y-4 animate-fade-up">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-bold uppercase flex items-center gap-2">
                  <Compass className="h-5 w-5 text-amber-400" /> Barberías Cerca
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">{nearbyGeoStatus}</p>
              </div>
              <button
                onClick={() => setNearbyModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {customerName || customerPhone ? (
              <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                Tus datos ({customerName || customerPhone}) se llevarán listos para agendar en 1 clic.
              </p>
            ) : null}

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {nearbyLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                </div>
              ) : nearbyShops.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-6 text-center text-xs text-zinc-400">
                  No hay otras barberías registradas cerca en este momento.
                </div>
              ) : (
                nearbyShops.map((s) => (
                  <div
                    key={s.slug}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/85 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {s.logo_url ? (
                          <img
                            src={s.logo_url}
                            alt={s.name}
                            className="h-11 w-11 shrink-0 rounded-xl object-cover border border-white/15"
                          />
                        ) : (
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-950"
                            style={{ backgroundColor: s.accent_color || "#F59E0B" }}
                          >
                            <Store className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{s.name}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {s.address || "Sede cercana"}
                          </p>
                        </div>
                      </div>
                      {s.distance_km !== null && (
                        <span className="shrink-0 rounded-lg bg-zinc-800 px-2 py-1 text-[11px] font-bold text-amber-300">
                          {s.distance_km} km
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/80">
                      <div className="text-[11px]">
                        {s.has_availability ? (
                          <span className="font-bold text-emerald-400">
                            🟢 Próximo turno: {s.next_slot} ({s.available_slots_count} libres)
                          </span>
                        ) : (
                          <span className="font-semibold text-zinc-500">
                            Sin turnos disponibles para {targetDate}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwitchToShop(s.slug)}
                        className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 shrink-0"
                      >
                        Agendar <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Vista Previa Grande de Corte / Servicio */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-zinc-950 shadow-2xl animate-fade-up"
          >
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
              aria-label="Cerrar vista previa"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={previewPhoto.url}
              alt={previewPhoto.title}
              className="max-h-[70vh] w-full object-contain bg-black"
            />
            <div className="p-4 border-t border-zinc-800 space-y-3">
              <div>
                <p className="font-bold text-base text-white">{previewPhoto.title}</p>
                {previewPhoto.description && (
                  <p className="text-xs text-zinc-400 mt-1">{previewPhoto.description}</p>
                )}
              </div>
              {previewPhoto.style && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStyle(previewPhoto.style);
                    setPreviewPhoto(null);
                  }}
                  className="btn-primary w-full py-2.5 text-xs"
                  style={{ background: accent, color: "#09090b" }}
                >
                  <Check className="h-4 w-4" /> Elegir este corte
                </button>
              )}
              {previewPhoto.service && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedService(previewPhoto.service);
                    setPreviewPhoto(null);
                  }}
                  className="btn-primary w-full py-2.5 text-xs"
                  style={{ background: accent, color: "#09090b" }}
                >
                  <Check className="h-4 w-4" /> Seleccionar este servicio
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Calificacion de Servicio (1 a 5 estrellas) */}
      {reviewTarget && (
        <div
          onClick={() => setReviewTarget(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-card w-full max-w-sm p-6 space-y-4 animate-fade-up"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-bold uppercase text-white">
                  Califica tu Servicio
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {reviewTarget.service_name} con{" "}
                  <strong className="text-zinc-200">{reviewTarget.barber_name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {reviewDone ? (
              <div className="text-center py-3 space-y-3">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30">
                  <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                </div>
                <p className="text-sm font-bold text-white">¡Gracias por tu calificación!</p>
                <p className="text-xs text-zinc-400">
                  Tu puntuación de {reviewRating} estrella(s) ya suma al ranking de{" "}
                  {reviewTarget.barber_name}.
                </p>
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="btn-primary w-full py-2.5 text-xs"
                  style={{ background: accent, color: "#09090b" }}
                >
                  Listo
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div className="flex items-center justify-center gap-2 py-2">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= reviewRating;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        className="p-1 transition-transform hover:scale-110 active:scale-95"
                        aria-label={`${star} estrellas`}
                      >
                        <Star
                          className={`h-9 w-9 transition ${
                            active
                              ? "fill-amber-400 text-amber-400 drop-shadow"
                              : "text-zinc-700 hover:text-zinc-500"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
                <p className="text-center text-xs font-bold text-amber-300">
                  {reviewRating === 5
                    ? "Excelente 🔥"
                    : reviewRating === 4
                    ? "Muy bueno 👍"
                    : reviewRating === 3
                    ? "Bueno"
                    : reviewRating === 2
                    ? "Regular"
                    : "Por mejorar"}
                </p>

                <textarea
                  rows={2}
                  maxLength={300}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Comentario opcional sobre tu corte..."
                  className="input-field text-xs"
                />

                {reviewError && <p className="text-xs text-red-400">{reviewError}</p>}

                <button
                  type="submit"
                  disabled={reviewBusy}
                  className="btn-primary w-full py-3"
                  style={{ background: accent, color: "#09090b" }}
                >
                  {reviewBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>Enviar {reviewRating} estrella(s)</>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
