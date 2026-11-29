import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  Bot,
  Camera,
  Check,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  LogOut,
  MapPin,
  Megaphone,
  Palette,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Scissors,
  Search,
  Send,
  Smartphone,
  Trash2,
  Tv,
  UserCheck,
  Users,
  Wallet,
  X,
  ZoomIn,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiRequest, apiUploadFile } from "../lib/api";
import { formatCop, todayIsoDate } from "../lib/format";
import CinematicBackdrop from "../components/CinematicBackdrop";

const EMPTY_BARBER = {
  name: "",
  email: "",
  password: "",
  specialty: "",
  commission_rate: 0.5,
  avatar_url: "",
};
const EMPTY_SERVICE = {
  name: "",
  description: "",
  price_cop: 25000,
  duration_min: 30,
  is_combo: false,
  image_url: "",
};
const EMPTY_STYLE = {
  name: "",
  description: "",
  service_id: "",
  image_url: "",
};
const EMPTY_PRODUCT = { name: "", price_cop: 18000, stock: 10 };
const EMPTY_PROMO = { title: "", discount_text: "20% OFF", description: "" };
const EMPTY_EXPENSE = { description: "", category: "insumos", amount_cop: "" };

const WEEK_DAYS = [
  { key: "0", label: "Lunes" },
  { key: "1", label: "Martes" },
  { key: "2", label: "Miércoles" },
  { key: "3", label: "Jueves" },
  { key: "4", label: "Viernes" },
  { key: "5", label: "Sábado" },
  { key: "6", label: "Domingo" },
];

function buildDefaultSchedule(openH = 8, closeH = 20) {
  const out = {};
  for (const d of WEEK_DAYS) {
    out[d.key] = { closed: false, open: openH, close: closeH };
  }
  return out;
}

export default function OwnerDashboard() {
  const { logout } = useAuth();
  const [tab, setTab] = useState("catalog"); // catalog | cash | customers | reports | whatsapp | broadcast | branding
  const [loading, setLoading] = useState(true);

  const [shop, setShop] = useState(null);
  const [barbers, setBarbers] = useState([]);
  const [services, setServices] = useState([]);
  const [styles, setStyles] = useState([]);
  const [products, setProducts] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [commissions, setCommissions] = useState([]);
  const [heatmap, setHeatmap] = useState([]);

  // Caja diaria y gastos
  const [cashDate, setCashDate] = useState(todayIsoDate());
  const [cashClose, setCashClose] = useState(null);
  const [cashLoading, setCashLoading] = useState(false);
  const [sendingCashWa, setSendingCashWa] = useState(false);
  const [newExpense, setNewExpense] = useState(EMPTY_EXPENSE);

  // CRM Clientes
  const [customers, setCustomers] = useState([]);
  const [crmLoading, setCrmLoading] = useState(false);
  const [crmQuery, setCrmQuery] = useState("");
  const [crmInactiveDays, setCrmInactiveDays] = useState(0);
  const [reengageMsg, setReengageMsg] = useState(
    "Hola {nombre}! Hace rato no te vemos por la silla. Esta semana tienes prioridad para tu corte, responde 1 para agendar."
  );
  const [reengageBusy, setReengageBusy] = useState(false);

  // WhatsApp state
  const [waStatus, setWaStatus] = useState(null);
  const [waLoading, setWaLoading] = useState(false);

  // Formularios + estado de edicion
  const [newBarber, setNewBarber] = useState(EMPTY_BARBER);
  const [editingBarberId, setEditingBarberId] = useState(null);
  const [uploadingBarberImg, setUploadingBarberImg] = useState(false);

  const [newService, setNewService] = useState(EMPTY_SERVICE);
  const [editingServiceId, setEditingServiceId] = useState(null);
  const [uploadingServiceImg, setUploadingServiceImg] = useState(false);

  const [newStyle, setNewStyle] = useState(EMPTY_STYLE);
  const [editingStyleId, setEditingStyleId] = useState(null);
  const [uploadingStyleImg, setUploadingStyleImg] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);

  const [newProduct, setNewProduct] = useState(EMPTY_PRODUCT);
  const [editingProductId, setEditingProductId] = useState(null);

  const [newPromo, setNewPromo] = useState(EMPTY_PROMO);
  const [editingPromoId, setEditingPromoId] = useState(null);

  const [broadcastMsg, setBroadcastMsg] = useState(
    "{Hola|Qué más} {nombre}! Esta semana tenemos promo en combo corte + barba. Responde 1 para agendar."
  );
  const [broadcastBusy, setBroadcastBusy] = useState(false);

  const [branding, setBranding] = useState({
    name: "",
    logo_url: "",
    accent_color: "#F59E0B",
    address: "",
    latitude: "",
    longitude: "",
    whatsapp_phone: "",
    google_maps_url: "",
    loyalty_target_cuts: 8,
    open_hour: 8,
    close_hour: 20,
    bot_only_when_busy: false,
    cancel_min_hours: 2,
  });
  const [weeklySchedule, setWeeklySchedule] = useState(() => buildDefaultSchedule(8, 20));
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, b, srv, st, prd, prm, rep, hm] = await Promise.all([
        apiRequest("/api/owner/shop"),
        apiRequest("/api/owner/barbers"),
        apiRequest("/api/owner/services"),
        apiRequest("/api/owner/styles"),
        apiRequest("/api/owner/products"),
        apiRequest("/api/owner/promotions"),
        apiRequest("/api/owner/reports/commissions"),
        apiRequest("/api/owner/reports/dead-hours"),
      ]);
      setShop(s);
      setBarbers(b);
      setServices(srv);
      setStyles(st || []);
      setProducts(prd);
      setPromotions(prm);
      setCommissions(rep.commissions || []);
      setHeatmap(hm.heatmap || []);
      setBranding({
        name: s.name || "",
        logo_url: s.logo_url || "",
        accent_color: s.accent_color || "#F59E0B",
        address: s.address || "",
        latitude: s.latitude ?? "",
        longitude: s.longitude ?? "",
        whatsapp_phone: s.whatsapp_phone || "",
        google_maps_url: s.google_maps_url || "",
        loyalty_target_cuts: s.loyalty_target_cuts || 8,
        open_hour: s.open_hour ?? 8,
        close_hour: s.close_hour ?? 20,
        bot_only_when_busy: Boolean(s.bot_only_when_busy),
        cancel_min_hours: s.cancel_min_hours ?? 2,
      });
      if (s.weekly_schedule_json) {
        try {
          const parsed = JSON.parse(s.weekly_schedule_json);
          setWeeklySchedule({ ...buildDefaultSchedule(s.open_hour ?? 8, s.close_hour ?? 20), ...parsed });
        } catch {
          setWeeklySchedule(buildDefaultSchedule(s.open_hour ?? 8, s.close_hour ?? 20));
        }
      } else {
        setWeeklySchedule(buildDefaultSchedule(s.open_hour ?? 8, s.close_hour ?? 20));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Cargar cierre de caja cuando se abre la pestaña o cambia la fecha
  const loadCashClose = useCallback(async (targetDate) => {
    setCashLoading(true);
    try {
      const res = await apiRequest(`/api/owner/cash-close?target_date=${targetDate}`);
      setCashClose(res);
    } catch (err) {
      console.error(err);
    } finally {
      setCashLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "cash") loadCashClose(cashDate);
  }, [tab, cashDate, loadCashClose]);

  // Cargar CRM de clientes
  const loadCustomers = useCallback(async (inactiveDays, query) => {
    setCrmLoading(true);
    try {
      const params = new URLSearchParams();
      if (inactiveDays > 0) params.set("inactive_days", String(inactiveDays));
      if (query.trim()) params.set("q", query.trim());
      const res = await apiRequest(`/api/owner/customers?${params.toString()}`);
      setCustomers(res.customers || []);
    } catch (err) {
      console.error(err);
    } finally {
      setCrmLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "customers") loadCustomers(crmInactiveDays, crmQuery);
  }, [tab, crmInactiveDays, crmQuery, loadCustomers]);

  // Polling estado WhatsApp
  const fetchWaStatus = useCallback(async () => {
    try {
      const res = await apiRequest("/api/owner/whatsapp/status");
      setWaStatus(res);
    } catch {
      setWaStatus({ status: "disconnected" });
    }
  }, []);

  useEffect(() => {
    if (tab !== "whatsapp") return;
    fetchWaStatus();
    const timer = setInterval(fetchWaStatus, 3500);
    return () => clearInterval(timer);
  }, [tab, fetchWaStatus]);

  async function handleConnectWa() {
    setWaLoading(true);
    try {
      const res = await apiRequest("/api/owner/whatsapp/connect", { method: "POST" });
      setWaStatus(res);
    } catch (err) {
      alert(err.message);
    } finally {
      setWaLoading(false);
    }
  }

  async function handleDisconnectWa() {
    if (!window.confirm("¿Desconectar el WhatsApp de esta barbería?")) return;
    setWaLoading(true);
    try {
      await apiRequest("/api/owner/whatsapp/disconnect", { method: "DELETE" });
      setWaStatus({ status: "disconnected" });
    } catch (err) {
      alert(err.message);
    } finally {
      setWaLoading(false);
    }
  }

  async function handleDownloadQr() {
    try {
      const blob = await apiRequest("/api/owner/qr-poster", { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-${shop?.slug || "barberia"}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CRUD BARBEROS ---
  async function handleSubmitBarber(e) {
    e.preventDefault();
    try {
      if (editingBarberId) {
        await apiRequest(`/api/owner/barbers/${editingBarberId}`, {
          method: "PATCH",
          body: {
            name: newBarber.name,
            specialty: newBarber.specialty || null,
            commission_rate: Number(newBarber.commission_rate),
            avatar_url: newBarber.avatar_url || null,
          },
        });
      } else {
        const created = await apiRequest("/api/owner/barbers", {
          method: "POST",
          body: {
            name: newBarber.name,
            email: newBarber.email,
            password: newBarber.password,
            specialty: newBarber.specialty || null,
            commission_rate: Number(newBarber.commission_rate),
          },
        });
        if (newBarber.avatar_url && created?.id) {
          await apiRequest(`/api/owner/barbers/${created.id}`, {
            method: "PATCH",
            body: { avatar_url: newBarber.avatar_url },
          });
        }
      }
      setEditingBarberId(null);
      setNewBarber(EMPTY_BARBER);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteBarber(barber) {
    if (!window.confirm(`¿Eliminar o desactivar a ${barber.name}?`)) return;
    try {
      const res = await apiRequest(`/api/owner/barbers/${barber.id}`, { method: "DELETE" });
      if (res?.deactivated) alert(res.detail);
      if (editingBarberId === barber.id) {
        setEditingBarberId(null);
        setNewBarber(EMPTY_BARBER);
      }
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CRUD SERVICIOS / CORTES ---
  async function handleSubmitService(e) {
    e.preventDefault();
    try {
      const payload = {
        name: newService.name,
        description: newService.description || null,
        price_cop: Number(newService.price_cop),
        duration_min: Number(newService.duration_min),
        is_combo: Boolean(newService.is_combo),
        image_url: newService.image_url || null,
      };
      if (editingServiceId) {
        await apiRequest(`/api/owner/services/${editingServiceId}`, {
          method: "PATCH",
          body: payload,
        });
      } else {
        await apiRequest("/api/owner/services", { method: "POST", body: payload });
      }
      setEditingServiceId(null);
      setNewService(EMPTY_SERVICE);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteService(srv) {
    if (!window.confirm(`¿Eliminar el servicio "${srv.name}"?`)) return;
    try {
      await apiRequest(`/api/owner/services/${srv.id}`, { method: "DELETE" });
      if (editingServiceId === srv.id) {
        setEditingServiceId(null);
        setNewService(EMPTY_SERVICE);
      }
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CRUD ESTILOS DE CORTE (SUB-MENU) ---
  async function handleSubmitStyle(e) {
    e.preventDefault();
    try {
      const payload = {
        name: newStyle.name,
        description: newStyle.description || null,
        service_id: newStyle.service_id ? Number(newStyle.service_id) : null,
        image_url: newStyle.image_url || null,
      };
      if (editingStyleId) {
        await apiRequest(`/api/owner/styles/${editingStyleId}`, {
          method: "PATCH",
          body: payload,
        });
      } else {
        await apiRequest("/api/owner/styles", { method: "POST", body: payload });
      }
      setEditingStyleId(null);
      setNewStyle(EMPTY_STYLE);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteStyle(style) {
    if (!window.confirm(`¿Eliminar el corte "${style.name}"?`)) return;
    try {
      await apiRequest(`/api/owner/styles/${style.id}`, { method: "DELETE" });
      if (editingStyleId === style.id) {
        setEditingStyleId(null);
        setNewStyle(EMPTY_STYLE);
      }
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CRUD PRODUCTOS ---
  async function handleSubmitProduct(e) {
    e.preventDefault();
    try {
      const payload = {
        name: newProduct.name,
        price_cop: Number(newProduct.price_cop),
        stock: Number(newProduct.stock),
      };
      if (editingProductId) {
        await apiRequest(`/api/owner/products/${editingProductId}`, {
          method: "PATCH",
          body: payload,
        });
      } else {
        await apiRequest("/api/owner/products", { method: "POST", body: payload });
      }
      setEditingProductId(null);
      setNewProduct(EMPTY_PRODUCT);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteProduct(prod) {
    if (!window.confirm(`¿Eliminar el producto "${prod.name}"?`)) return;
    try {
      await apiRequest(`/api/owner/products/${prod.id}`, { method: "DELETE" });
      if (editingProductId === prod.id) {
        setEditingProductId(null);
        setNewProduct(EMPTY_PRODUCT);
      }
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CRUD PROMOCIONES ---
  async function handleSubmitPromo(e) {
    e.preventDefault();
    try {
      const payload = {
        title: newPromo.title,
        discount_text: newPromo.discount_text || null,
        description: newPromo.description || null,
      };
      if (editingPromoId) {
        await apiRequest(`/api/owner/promotions/${editingPromoId}`, {
          method: "PATCH",
          body: payload,
        });
      } else {
        await apiRequest("/api/owner/promotions", { method: "POST", body: payload });
      }
      setEditingPromoId(null);
      setNewPromo(EMPTY_PROMO);
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeletePromo(promo) {
    if (!window.confirm(`¿Eliminar la promoción "${promo.title}"?`)) return;
    try {
      await apiRequest(`/api/owner/promotions/${promo.id}`, { method: "DELETE" });
      if (editingPromoId === promo.id) {
        setEditingPromoId(null);
        setNewPromo(EMPTY_PROMO);
      }
      loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  // --- CAJA Y GASTOS ---
  async function handleAddExpense(e) {
    e.preventDefault();
    try {
      await apiRequest("/api/owner/expenses", {
        method: "POST",
        body: {
          description: newExpense.description,
          category: newExpense.category,
          amount_cop: Number(newExpense.amount_cop),
        },
      });
      setNewExpense(EMPTY_EXPENSE);
      loadCashClose(cashDate);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteExpense(expId) {
    if (!window.confirm("¿Eliminar este gasto?")) return;
    try {
      await apiRequest(`/api/owner/expenses/${expId}`, { method: "DELETE" });
      loadCashClose(cashDate);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleSendCashCloseWa() {
    setSendingCashWa(true);
    try {
      const res = await apiRequest(`/api/owner/cash-close/send-wa?target_date=${cashDate}`, {
        method: "POST",
      });
      alert(`Resumen de cierre enviado por WhatsApp a ${res.sent_to}.`);
    } catch (err) {
      alert(err.message);
    } finally {
      setSendingCashWa(false);
    }
  }

  // --- CRM REACTIVACION ---
  async function handleReengage(e) {
    e.preventDefault();
    const days = crmInactiveDays > 0 ? crmInactiveDays : 20;
    setReengageBusy(true);
    try {
      const res = await apiRequest("/api/owner/customers/reengage", {
        method: "POST",
        body: { inactive_days: days, message: reengageMsg },
      });
      alert(
        `Reactivación encolada para ${res.queued_recipients} cliente(s) con +${days} días sin visita.`
      );
    } catch (err) {
      alert(err.message);
    } finally {
      setReengageBusy(false);
    }
  }

  async function handleEnqueueBroadcast(e) {
    e.preventDefault();
    setBroadcastBusy(true);
    try {
      const res = await apiRequest("/api/owner/broadcast/enqueue", {
        method: "POST",
        body: { message: broadcastMsg },
      });
      alert(
        `Difusión encolada para ${res.queued_recipients} cliente(s). El Worker la enviará con pausas anti-bloqueo.`
      );
    } catch (err) {
      alert(err.message);
    } finally {
      setBroadcastBusy(false);
    }
  }

  async function handleSaveBranding(e) {
    e.preventDefault();
    try {
      await apiRequest("/api/owner/shop/branding", {
        method: "PATCH",
        body: {
          ...branding,
          latitude: branding.latitude !== "" ? Number(branding.latitude) : null,
          longitude: branding.longitude !== "" ? Number(branding.longitude) : null,
          loyalty_target_cuts: Number(branding.loyalty_target_cuts),
          open_hour: Number(branding.open_hour),
          close_hour: Number(branding.close_hour),
          cancel_min_hours: Number(branding.cancel_min_hours),
          bot_only_when_busy: Boolean(branding.bot_only_when_busy),
          weekly_schedule_json: JSON.stringify(weeklySchedule),
        },
      });
      alert("Configuración, horarios y branding actualizados.");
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
        <div className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-5">
          <div className="flex items-center gap-3 min-w-0">
            {shop?.logo_url ? (
              <img
                src={shop.logo_url}
                alt={shop.name}
                className="h-11 w-11 shrink-0 rounded-2xl object-cover border border-white/20"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-zinc-950 shadow-lg shadow-amber-500/20">
                <Scissors className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl font-bold uppercase tracking-wide leading-tight text-white">
                {shop?.name || "Mi Barbería"}
              </h1>
              {shop && (
                <div className="flex flex-wrap items-center gap-3 mt-0.5">
                  <Link
                    to={`/b/${shop.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:underline"
                  >
                    PWA Pública (/b/{shop.slug}) <ExternalLink className="h-3 w-3" />
                  </Link>
                  <Link
                    to={`/tv/${shop.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:underline"
                  >
                    <Tv className="h-3 w-3" /> Modo TV (/tv/{shop.slug})
                  </Link>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link to="/barber" className="btn-secondary text-xs py-2 px-3.5">
              Mi Silla
            </Link>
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

      <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-5 space-y-5">
        {/* Tabs responsivas */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[
            { id: "catalog", label: "Equipo y Catálogo", icon: Users },
            { id: "cash", label: "Caja y Gastos", icon: Wallet },
            { id: "customers", label: "Clientes CRM", icon: UserCheck },
            { id: "reports", label: "Comisiones", icon: BarChart3 },
            { id: "whatsapp", label: "WhatsApp & QR", icon: QrCode },
            { id: "broadcast", label: "Difusión", icon: Megaphone },
            { id: "branding", label: "Horarios y Branding", icon: Palette },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs sm:text-sm font-semibold transition ${
                  tab === t.id
                    ? "bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/20"
                    : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <Icon className="h-4 w-4" /> {t.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
          </div>
        ) : (
          <>
            {/* TAB: EQUIPO Y CATALOGO (CRUD COMPLETO + SUBIDA DE FOTOS) */}
            {tab === "catalog" && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* SERVICIOS / CORTES */}
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Servicios y Cortes ({services.length})</h2>
                    {editingServiceId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingServiceId(null);
                          setNewService(EMPTY_SERVICE);
                        }}
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Cancelar edición
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {services.map((s) => (
                      <div
                        key={s.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                          editingServiceId === s.id
                            ? "border-amber-500 bg-amber-500/10"
                            : "border-zinc-800/80 bg-zinc-950/80"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {s.image_url && (
                            <img
                              src={s.image_url}
                              alt={s.name}
                              className="h-10 w-10 shrink-0 rounded-lg object-cover border border-white/10"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <strong className="text-sm text-white truncate">{s.name}</strong>
                              {s.is_combo && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                  COMBO
                                </span>
                              )}
                            </div>
                            <p className="text-zinc-400 mt-0.5 truncate">
                              {formatCop(s.price_cop)} • {s.duration_min} min
                              {s.description ? ` • ${s.description}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingServiceId(s.id);
                              setNewService({
                                name: s.name,
                                description: s.description || "",
                                price_cop: s.price_cop,
                                duration_min: s.duration_min,
                                is_combo: s.is_combo,
                                image_url: s.image_url || "",
                              });
                            }}
                            className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                            title="Editar servicio"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteService(s)}
                            className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                            title="Eliminar servicio"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSubmitService} className="space-y-2.5 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      {editingServiceId ? "Editando servicio" : "Nuevo servicio / corte"}
                    </p>
                    <input
                      required
                      placeholder="Nombre (ej. Corte Fade + Barba)"
                      value={newService.name}
                      onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <input
                      placeholder="Descripción corta (opcional)"
                      value={newService.description}
                      onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        type="number"
                        placeholder="Precio COP"
                        value={newService.price_cop}
                        onChange={(e) => setNewService({ ...newService, price_cop: e.target.value })}
                        className="input-field py-2.5 text-xs"
                      />
                      <input
                        required
                        type="number"
                        placeholder="Duración (min)"
                        value={newService.duration_min}
                        onChange={(e) =>
                          setNewService({ ...newService, duration_min: e.target.value })
                        }
                        className="input-field py-2.5 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="btn-secondary flex-1 py-2 text-xs cursor-pointer">
                        {uploadingServiceImg ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <Camera className="h-3.5 w-3.5 text-amber-400" />
                            {newService.image_url ? "Cambiar foto del corte" : "Subir foto del corte"}
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setUploadingServiceImg(true);
                            try {
                              const up = await apiUploadFile("/api/owner/upload?folder=services", file);
                              setNewService((prev) => ({ ...prev, image_url: up.url }));
                            } catch (err) {
                              alert(err.message);
                            } finally {
                              setUploadingServiceImg(false);
                            }
                          }}
                        />
                      </label>
                      {newService.image_url && (
                        <img
                          src={newService.image_url}
                          alt="Preview"
                          className="h-9 w-9 rounded-lg object-cover border border-amber-500/40"
                        />
                      )}
                    </div>
                    <label className="flex items-center gap-2 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={newService.is_combo}
                        onChange={(e) => setNewService({ ...newService, is_combo: e.target.checked })}
                        className="accent-amber-500"
                      />
                      Marcar como Combo
                    </label>
                    <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                      {editingServiceId ? (
                        <>
                          <Check className="h-4 w-4" /> Guardar cambios
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" /> Agregar Servicio
                        </>
                      )}
                    </button>
                  </form>
                </section>

                {/* ESTILOS DE CORTE (SUB-MENU CON FOTOS) */}
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-bold text-base">Estilos de Corte ({styles.length})</h2>
                      <p className="text-[11px] text-zinc-400">
                        Sub-menú visual con vista previa grande al seleccionar un corte.
                      </p>
                    </div>
                    {editingStyleId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStyleId(null);
                          setNewStyle(EMPTY_STYLE);
                        }}
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Cancelar
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {styles.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-3">
                        Agrega cortes (ej. Mid Fade, Low Taper, Mullet, Clásico) con su foto para que el cliente elija.
                      </p>
                    ) : (
                      styles.map((st) => {
                        const parentSrv = services.find((s) => s.id === st.service_id);
                        return (
                          <div
                            key={st.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                              editingStyleId === st.id
                                ? "border-amber-500 bg-amber-500/10"
                                : "border-zinc-800/80 bg-zinc-950/80"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {st.image_url ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewPhoto({
                                      url: st.image_url,
                                      title: st.name,
                                      description: st.description,
                                    })
                                  }
                                  className="relative group h-11 w-11 shrink-0 rounded-lg overflow-hidden border border-white/15"
                                  title="Ver foto grande"
                                >
                                  <img
                                    src={st.image_url}
                                    alt={st.name}
                                    className="h-full w-full object-cover"
                                  />
                                  <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                    <ZoomIn className="h-4 w-4 text-white" />
                                  </span>
                                </button>
                              ) : (
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
                                  <Scissors className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <strong className="text-sm text-white truncate block">{st.name}</strong>
                                <p className="text-[11px] text-amber-400/90 truncate">
                                  {parentSrv ? parentSrv.name : "Todos los servicios de corte"}
                                </p>
                                {st.description && (
                                  <p className="text-zinc-400 truncate">{st.description}</p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStyleId(st.id);
                                  setNewStyle({
                                    name: st.name,
                                    description: st.description || "",
                                    service_id: st.service_id ? String(st.service_id) : "",
                                    image_url: st.image_url || "",
                                  });
                                }}
                                className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                                title="Editar estilo"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStyle(st)}
                                className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                                title="Eliminar estilo"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form onSubmit={handleSubmitStyle} className="space-y-2.5 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      {editingStyleId ? "Editando estilo de corte" : "Nuevo estilo de corte"}
                    </p>
                    <input
                      required
                      placeholder="Nombre del corte (ej. Mid Fade, Low Taper, Mullet)"
                      value={newStyle.name}
                      onChange={(e) => setNewStyle({ ...newStyle, name: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <select
                      value={newStyle.service_id}
                      onChange={(e) => setNewStyle({ ...newStyle, service_id: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    >
                      <option value="">Mostrar en todos los servicios de corte / combo</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          Solo en: {s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Descripción corta (ej. Degradado medio a cero)"
                      value={newStyle.description}
                      onChange={(e) => setNewStyle({ ...newStyle, description: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <label className="btn-secondary flex-1 py-2 text-xs cursor-pointer">
                        {uploadingStyleImg ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <Camera className="h-3.5 w-3.5 text-amber-400" />
                            {newStyle.image_url ? "Cambiar foto del estilo" : "Subir foto del estilo"}
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setUploadingStyleImg(true);
                            try {
                              const up = await apiUploadFile("/api/owner/upload?folder=styles", file);
                              setNewStyle((prev) => ({ ...prev, image_url: up.url }));
                            } catch (err) {
                              alert(err.message);
                            } finally {
                              setUploadingStyleImg(false);
                            }
                          }}
                        />
                      </label>
                      {newStyle.image_url && (
                        <img
                          src={newStyle.image_url}
                          alt="Preview estilo"
                          className="h-9 w-9 rounded-lg object-cover border border-amber-500/40"
                        />
                      )}
                    </div>
                    <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                      {editingStyleId ? (
                        <>
                          <Check className="h-4 w-4" /> Guardar estilo
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" /> Agregar Estilo de Corte
                        </>
                      )}
                    </button>
                  </form>
                </section>

                {/* PROMOCIONES */}
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Promociones ({promotions.length})</h2>
                    {editingPromoId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPromoId(null);
                          setNewPromo(EMPTY_PROMO);
                        }}
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Cancelar edición
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {promotions.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-3">No has creado promociones aún.</p>
                    ) : (
                      promotions.map((p) => (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                            editingPromoId === p.id
                              ? "border-amber-500 bg-amber-500/10"
                              : "border-zinc-800/80 bg-zinc-950/80"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <strong className="text-sm text-white truncate">{p.title}</strong>
                              {p.discount_text && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                  {p.discount_text}
                                </span>
                              )}
                            </div>
                            {p.description && (
                              <p className="text-zinc-400 mt-0.5 truncate">{p.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPromoId(p.id);
                                setNewPromo({
                                  title: p.title,
                                  discount_text: p.discount_text || "",
                                  description: p.description || "",
                                });
                              }}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                              title="Editar promoción"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePromo(p)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                              title="Eliminar promoción"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSubmitPromo} className="space-y-2.5 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      {editingPromoId ? "Editando promoción" : "Nueva promoción"}
                    </p>
                    <input
                      required
                      placeholder="Título (ej. Martes de Combo)"
                      value={newPromo.title}
                      onChange={(e) => setNewPromo({ ...newPromo, title: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <input
                      placeholder="Etiqueta (ej. 20% OFF)"
                      value={newPromo.discount_text}
                      onChange={(e) => setNewPromo({ ...newPromo, discount_text: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <input
                      placeholder="Descripción"
                      value={newPromo.description}
                      onChange={(e) => setNewPromo({ ...newPromo, description: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                      {editingPromoId ? (
                        <>
                          <Check className="h-4 w-4" /> Guardar cambios
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" /> Publicar Promo
                        </>
                      )}
                    </button>
                  </form>
                </section>

                {/* EQUIPO DE BARBEROS */}
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Equipo de Barberos ({barbers.length})</h2>
                    {editingBarberId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBarberId(null);
                          setNewBarber(EMPTY_BARBER);
                        }}
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Cancelar edición
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {barbers.map((b) => (
                      <div
                        key={b.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                          editingBarberId === b.id
                            ? "border-amber-500 bg-amber-500/10"
                            : "border-zinc-800/80 bg-zinc-950/80"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {b.avatar_url && (
                            <img
                              src={b.avatar_url}
                              alt={b.name}
                              className="h-10 w-10 shrink-0 rounded-full object-cover border border-white/15"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <strong className="text-sm text-white truncate">{b.name}</strong>
                              {!b.is_active && (
                                <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                                  INACTIVO
                                </span>
                              )}
                            </div>
                            <p className="text-zinc-400 mt-0.5 truncate">
                              {b.email} • {Math.round(b.commission_rate * 100)}%
                              {b.specialty ? ` • ${b.specialty}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBarberId(b.id);
                              setNewBarber({
                                name: b.name,
                                email: b.email,
                                password: "",
                                specialty: b.specialty || "",
                                commission_rate: b.commission_rate,
                                avatar_url: b.avatar_url || "",
                              });
                            }}
                            className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                            title="Editar barbero"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {b.role !== "owner" && (
                            <button
                              type="button"
                              onClick={() => handleDeleteBarber(b)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                              title="Eliminar barbero"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSubmitBarber} className="space-y-2.5 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      {editingBarberId ? "Editando barbero" : "Agregar barbero"}
                    </p>
                    <input
                      required
                      placeholder="Nombre"
                      value={newBarber.name}
                      onChange={(e) => setNewBarber({ ...newBarber, name: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    {!editingBarberId && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          required
                          type="email"
                          placeholder="Correo"
                          value={newBarber.email}
                          onChange={(e) => setNewBarber({ ...newBarber, email: e.target.value })}
                          className="input-field py-2.5 text-xs"
                        />
                        <input
                          required
                          type="password"
                          minLength={6}
                          placeholder="Contraseña"
                          value={newBarber.password}
                          onChange={(e) => setNewBarber({ ...newBarber, password: e.target.value })}
                          className="input-field py-2.5 text-xs"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        placeholder="Especialidad (ej. Fade)"
                        value={newBarber.specialty}
                        onChange={(e) => setNewBarber({ ...newBarber, specialty: e.target.value })}
                        className="input-field py-2.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        placeholder="Comisión (ej. 0.5)"
                        value={newBarber.commission_rate}
                        onChange={(e) =>
                          setNewBarber({ ...newBarber, commission_rate: e.target.value })
                        }
                        className="input-field py-2.5 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="btn-secondary flex-1 py-2 text-xs cursor-pointer">
                        {uploadingBarberImg ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <Camera className="h-3.5 w-3.5 text-amber-400" />
                            {newBarber.avatar_url ? "Cambiar foto barbero" : "Subir foto barbero"}
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setUploadingBarberImg(true);
                            try {
                              const up = await apiUploadFile("/api/owner/upload?folder=barbers", file);
                              setNewBarber((prev) => ({ ...prev, avatar_url: up.url }));
                            } catch (err) {
                              alert(err.message);
                            } finally {
                              setUploadingBarberImg(false);
                            }
                          }}
                        />
                      </label>
                      {newBarber.avatar_url && (
                        <img
                          src={newBarber.avatar_url}
                          alt="Avatar"
                          className="h-9 w-9 rounded-full object-cover border border-amber-500/40"
                        />
                      )}
                    </div>
                    <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                      {editingBarberId ? (
                        <>
                          <Check className="h-4 w-4" /> Guardar cambios
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" /> Crear Barbero
                        </>
                      )}
                    </button>
                  </form>
                </section>

                {/* PRODUCTOS MINI POS */}
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Productos Mini POS ({products.length})</h2>
                    {editingProductId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProductId(null);
                          setNewProduct(EMPTY_PRODUCT);
                        }}
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        <X className="h-3.5 w-3.5" /> Cancelar edición
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {products.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-3">Sin productos registrados aún.</p>
                    ) : (
                      products.map((p) => (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                            editingProductId === p.id
                              ? "border-amber-500 bg-amber-500/10"
                              : "border-zinc-800/80 bg-zinc-950/80"
                          }`}
                        >
                          <div className="min-w-0">
                            <strong className="text-sm text-white truncate block">{p.name}</strong>
                            <p className="text-zinc-400 mt-0.5">
                              {formatCop(p.price_cop)} • Stock: {p.stock}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProductId(p.id);
                                setNewProduct({
                                  name: p.name,
                                  price_cop: p.price_cop,
                                  stock: p.stock,
                                });
                              }}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-amber-400 hover:text-amber-300"
                              title="Editar producto"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p)}
                              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-red-500 hover:text-red-400"
                              title="Eliminar producto"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSubmitProduct} className="space-y-2.5 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      {editingProductId ? "Editando producto" : "Nuevo producto"}
                    </p>
                    <input
                      required
                      placeholder="Producto (ej. Cera mate)"
                      value={newProduct.name}
                      onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                      className="input-field py-2.5 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        type="number"
                        placeholder="Precio COP"
                        value={newProduct.price_cop}
                        onChange={(e) => setNewProduct({ ...newProduct, price_cop: e.target.value })}
                        className="input-field py-2.5 text-xs"
                      />
                      <input
                        required
                        type="number"
                        placeholder="Stock"
                        value={newProduct.stock}
                        onChange={(e) => setNewProduct({ ...newProduct, stock: e.target.value })}
                        className="input-field py-2.5 text-xs"
                      />
                    </div>
                    <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                      {editingProductId ? (
                        <>
                          <Check className="h-4 w-4" /> Guardar cambios
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" /> Agregar Producto
                        </>
                      )}
                    </button>
                  </form>
                </section>
              </div>
            )}

            {/* TAB: CAJA DIARIA Y GASTOS */}
            {tab === "cash" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={cashDate}
                      onChange={(e) => setCashDate(e.target.value)}
                      className="rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100"
                    />
                    <button
                      onClick={() => loadCashClose(cashDate)}
                      className="btn-secondary py-2 px-3 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Actualizar
                    </button>
                  </div>
                  <button
                    onClick={handleSendCashCloseWa}
                    disabled={sendingCashWa}
                    className="btn-primary py-2 px-4 text-xs"
                  >
                    {sendingCashWa ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" /> Enviar cierre por WhatsApp
                      </>
                    )}
                  </button>
                </div>

                {cashLoading || !cashClose ? (
                  <div className="py-10 flex justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                  </div>
                ) : (
                  <>
                    <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="card p-4">
                        <p className="text-xs text-zinc-400">
                          Ingresos Brutos ({cashClose.transactions_count} cortes)
                        </p>
                        <p className="mt-1 text-xl font-extrabold text-white">
                          {formatCop(cashClose.gross_cop)}
                        </p>
                      </div>
                      <div className="card p-4">
                        <p className="text-xs text-zinc-400">Comisiones Barberos</p>
                        <p className="mt-1 text-xl font-extrabold text-amber-400">
                          {formatCop(cashClose.barber_payout_cop)}
                        </p>
                      </div>
                      <div className="card p-4">
                        <p className="text-xs text-zinc-400">Gastos del Día</p>
                        <p className="mt-1 text-xl font-extrabold text-red-400">
                          {formatCop(cashClose.total_expenses_cop)}
                        </p>
                      </div>
                      <div className="card p-4 border-emerald-500/30 bg-emerald-500/5">
                        <p className="text-xs text-emerald-300">Neto Real Casa</p>
                        <p className="mt-1 text-xl font-extrabold text-emerald-400">
                          {formatCop(cashClose.net_after_expenses_cop)}
                        </p>
                      </div>
                    </section>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      {/* Desglose por metodo de pago */}
                      <section className="card p-5 space-y-3">
                        <h2 className="font-bold text-base">Desglose por Método de Pago</h2>
                        <div className="space-y-2 text-sm">
                          {[
                            { key: "efectivo", label: "💵 Efectivo" },
                            { key: "nequi", label: "📱 Nequi" },
                            { key: "daviplata", label: "📱 Daviplata" },
                            { key: "tarjeta", label: "💳 Tarjeta" },
                            { key: "transferencia", label: "🏦 Transferencia" },
                          ].map((m) => (
                            <div
                              key={m.key}
                              className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-4 py-2.5"
                            >
                              <span className="text-zinc-300">{m.label}</span>
                              <span className="font-bold text-white">
                                {formatCop(cashClose.by_method?.[m.key] || 0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Gastos del dia */}
                      <section className="card p-5 space-y-4">
                        <h2 className="font-bold text-base flex items-center gap-2">
                          <Receipt className="h-4 w-4 text-red-400" /> Gastos del Día (
                          {cashClose.expenses?.length || 0})
                        </h2>
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {!cashClose.expenses?.length ? (
                            <p className="text-xs text-zinc-500 py-2">
                              No hay gastos registrados en esta fecha.
                            </p>
                          ) : (
                            cashClose.expenses.map((exp) => (
                              <div
                                key={exp.id}
                                className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-3 py-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-white truncate">{exp.description}</p>
                                  <p className="text-zinc-400 uppercase text-[10px]">
                                    {exp.category}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-bold text-red-400">
                                    -{formatCop(exp.amount_cop)}
                                  </span>
                                  <button
                                    onClick={() => handleDeleteExpense(exp.id)}
                                    className="text-zinc-400 hover:text-red-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <form onSubmit={handleAddExpense} className="space-y-2.5 pt-3 border-t border-zinc-800">
                          <input
                            required
                            placeholder="Descripción (ej. Cuchillas, talco, aseo)"
                            value={newExpense.description}
                            onChange={(e) =>
                              setNewExpense({ ...newExpense, description: e.target.value })
                            }
                            className="input-field py-2.5 text-xs"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={newExpense.category}
                              onChange={(e) =>
                                setNewExpense({ ...newExpense, category: e.target.value })
                              }
                              className="input-field py-2.5 text-xs"
                            >
                              <option value="insumos">Insumos</option>
                              <option value="aseo">Aseo</option>
                              <option value="servicios">Servicios</option>
                              <option value="otros">Otros</option>
                            </select>
                            <input
                              required
                              type="number"
                              min="1"
                              placeholder="Valor COP"
                              value={newExpense.amount_cop}
                              onChange={(e) =>
                                setNewExpense({ ...newExpense, amount_cop: e.target.value })
                              }
                              className="input-field py-2.5 text-xs"
                            />
                          </div>
                          <button type="submit" className="btn-primary w-full py-2.5 text-xs">
                            <Plus className="h-4 w-4" /> Registrar Gasto
                          </button>
                        </form>
                      </section>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB: CLIENTES CRM */}
            {tab === "customers" && (
              <div className="space-y-5">
                <section className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                    <input
                      value={crmQuery}
                      onChange={(e) => setCrmQuery(e.target.value)}
                      placeholder="Buscar por nombre o WhatsApp..."
                      className="input-with-icon py-2 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { days: 0, label: "Todos" },
                      { days: 15, label: "+15 días inactivos" },
                      { days: 20, label: "+20 días" },
                      { days: 30, label: "+30 días" },
                    ].map((f) => (
                      <button
                        key={f.days}
                        onClick={() => setCrmInactiveDays(f.days)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          crmInactiveDays === f.days
                            ? "bg-amber-500 text-zinc-950"
                            : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </section>

                {/* Reactivacion dirigida a inactivos */}
                <section className="card p-5 space-y-3 border-amber-500/30">
                  <h2 className="font-bold text-sm text-amber-400">
                    Reactivar Clientes Inactivos (+{crmInactiveDays > 0 ? crmInactiveDays : 20} días)
                  </h2>
                  <form onSubmit={handleReengage} className="flex flex-col sm:flex-row gap-2">
                    <input
                      required
                      value={reengageMsg}
                      onChange={(e) => setReengageMsg(e.target.value)}
                      className="input-field py-2.5 text-xs flex-1"
                    />
                    <button
                      type="submit"
                      disabled={reengageBusy}
                      className="btn-primary py-2.5 px-4 text-xs whitespace-nowrap"
                    >
                      {reengageBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" /> Enviar a inactivos
                        </>
                      )}
                    </button>
                  </form>
                </section>

                {/* Listado de clientes */}
                {crmLoading ? (
                  <div className="py-10 flex justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                  </div>
                ) : customers.length === 0 ? (
                  <div className="card p-8 text-center text-sm text-zinc-400">
                    No hay clientes que coincidan con este filtro.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {customers.map((c) => (
                      <div
                        key={c.id}
                        className="card p-4 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {c.last_cut_photo_url ? (
                            <img
                              src={c.last_cut_photo_url}
                              alt={c.name}
                              className="h-12 w-12 shrink-0 rounded-xl object-cover border border-amber-500/30"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-800 font-bold text-amber-400">
                              {(c.name || "C")[0].toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-bold text-white truncate">{c.name}</p>
                            <p className="text-zinc-400">{c.phone}</p>
                            <p className="text-zinc-400">
                              ✂️ {c.completed_cuts} cortes • ⭐ {c.loyalty_stamps} sellos • 💰{" "}
                              <span className="text-emerald-400 font-semibold">
                                {formatCop(c.total_spent_cop)}
                              </span>
                            </p>
                            {c.favorite_barber_name && (
                              <p className="text-zinc-500">Barbero fav: {c.favorite_barber_name}</p>
                            )}
                            {c.style_notes && (
                              <p className="text-amber-300/90 italic truncate">"{c.style_notes}"</p>
                            )}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${
                            c.days_since_visit >= 20
                              ? "bg-red-500/15 text-red-300"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          Hace {c.days_since_visit}d
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: COMISIONES Y HORAS MUERTAS */}
            {tab === "reports" && (
              <div className="space-y-5">
                <section className="card p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Liquidación de Comisiones</h2>
                    <button
                      onClick={loadAll}
                      className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Actualizar
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="border-b border-zinc-800 text-zinc-400">
                        <tr>
                          <th className="py-2.5 pr-3">Barbero</th>
                          <th className="py-2.5 pr-3">%</th>
                          <th className="py-2.5 pr-3">Cortes</th>
                          <th className="py-2.5 pr-3">Total Bruto</th>
                          <th className="py-2.5 pr-3">Pago Barbero</th>
                          <th className="py-2.5">Neto Casa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60">
                        {commissions.map((c) => (
                          <tr key={c.barber_id}>
                            <td className="py-3 pr-3 font-semibold">{c.barber_name}</td>
                            <td className="py-3 pr-3">{Math.round(c.commission_rate * 100)}%</td>
                            <td className="py-3 pr-3">{c.services_count}</td>
                            <td className="py-3 pr-3">{formatCop(c.gross_cop)}</td>
                            <td className="py-3 pr-3 font-bold text-amber-400">
                              {formatCop(c.barber_payout_cop)}
                            </td>
                            <td className="py-3 font-bold text-emerald-400">
                              {formatCop(c.shop_net_cop)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="card p-5 space-y-3">
                  <h2 className="font-bold text-base">Mapa de Calor (Horas Pico vs Muertas)</h2>
                  <div className="space-y-2 overflow-x-auto">
                    {heatmap.map((row) => (
                      <div key={row.day} className="flex items-center gap-1.5 text-xs">
                        <span className="w-10 font-bold text-zinc-400 shrink-0">{row.day}</span>
                        {Object.entries(row.hours).map(([hr, count]) => (
                          <div
                            key={hr}
                            title={`${row.day} ${hr}: ${count} citas`}
                            className={`flex h-8 w-11 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold ${
                              count === 0
                                ? "border-zinc-800 bg-zinc-950 text-zinc-600"
                                : count <= 2
                                ? "border-amber-500/30 bg-amber-500/20 text-amber-300"
                                : "border-amber-500 bg-amber-500 text-zinc-950"
                            }`}
                          >
                            {count || hr.slice(0, 2)}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB: WHATSAPP & QR */}
            {tab === "whatsapp" && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <section className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base flex items-center gap-2">
                      <Smartphone className="h-4 w-4 text-emerald-400" /> Bot de WhatsApp
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        waStatus?.status === "open"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-zinc-800 text-zinc-300"
                      }`}
                    >
                      {waStatus?.status || shop?.wa_status || "disconnected"}
                    </span>
                  </div>

                  {waStatus?.status === "open" ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200 space-y-1">
                      <p className="font-bold text-sm">✅ WhatsApp conectado y atendiendo</p>
                      <p>Línea activa: {waStatus.phone || shop?.wa_connected_phone || "Vinculada"}</p>
                    </div>
                  ) : waStatus?.qrDataUrl ? (
                    <div className="flex flex-col items-center gap-3 rounded-xl bg-white p-4">
                      <img src={waStatus.qrDataUrl} alt="QR WhatsApp" className="h-56 w-56" />
                      <p className="text-xs font-medium text-zinc-700 text-center">
                        Escanea en WhatsApp → Dispositivos vinculados → Vincular dispositivo
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">
                      Pulsa el botón para generar el código QR y activar tu asistente automático 24/7.
                    </p>
                  )}

                  <div className="flex gap-2">
                    <button
                      onClick={handleConnectWa}
                      disabled={waLoading}
                      className="btn-primary flex-1 text-xs"
                    >
                      {waLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Conectar / Generar QR"}
                    </button>
                    {waStatus?.status === "open" && (
                      <button
                        onClick={handleDisconnectWa}
                        disabled={waLoading}
                        className="btn-secondary text-xs text-red-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </section>

                <section className="card p-5 space-y-4 flex flex-col justify-between">
                  <div>
                    <h2 className="font-bold text-base flex items-center gap-2">
                      <QrCode className="h-4 w-4 text-amber-400" /> Código QR y Pantalla TV
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                      Descarga e imprime el código QR de tu barbería. Al escanearlo, tus clientes
                      abren directamente tu app de citas y fila virtual en{" "}
                      <span className="text-amber-400 font-semibold">/b/{shop?.slug}</span>.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <button onClick={handleDownloadQr} className="btn-primary w-full">
                      <Download className="h-4 w-4" /> Descargar QR PNG imprimible
                    </button>
                    {shop && (
                      <Link to={`/tv/${shop.slug}`} target="_blank" className="btn-secondary w-full">
                        <Tv className="h-4 w-4 text-emerald-400" /> Abrir Pantalla TV en Vivo
                      </Link>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* TAB: DIFUSION MASIVA */}
            {tab === "broadcast" && (
              <section className="card p-5 sm:p-6 max-w-2xl space-y-4">
                <div>
                  <h2 className="font-bold text-base">Difusión Masiva por WhatsApp (Anti-Bloqueo)</h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Usa <code>{"{nombre}"}</code> para personalizar con el nombre del cliente y{" "}
                    <code>{"{Hola|Qué más}"}</code> para variar el saludo automáticamente. El Worker
                    enviará con pausas aleatorias de 10–20 segundos.
                  </p>
                </div>
                <form onSubmit={handleEnqueueBroadcast} className="space-y-3">
                  <textarea
                    rows={4}
                    required
                    value={broadcastMsg}
                    onChange={(e) => setBroadcastMsg(e.target.value)}
                    className="input-field"
                  />
                  <button type="submit" disabled={broadcastBusy} className="btn-primary w-full">
                    {broadcastBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Send className="h-4 w-4" /> Encolar difusión a mis clientes
                      </>
                    )}
                  </button>
                </form>
              </section>
            )}

            {/* TAB: HORARIOS, REGLAS DEL BOT Y BRANDING */}
            {tab === "branding" && (
              <form onSubmit={handleSaveBranding} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <section className="card p-5 sm:p-6 space-y-4">
                  <h2 className="font-bold text-base">Identidad y Reglas del Bot</h2>

                  {/* Subida real del logo */}
                  <div className="flex items-center gap-3">
                    {branding.logo_url ? (
                      <img
                        src={branding.logo_url}
                        alt="Logo"
                        className="h-14 w-14 rounded-2xl object-cover border border-amber-500/40"
                      />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-800 text-amber-400">
                        <Scissors className="h-6 w-6" />
                      </div>
                    )}
                    <label className="btn-secondary py-2 px-4 text-xs cursor-pointer">
                      {uploadingLogo ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Camera className="h-4 w-4 text-amber-400" /> Subir logo de la barbería
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploadingLogo(true);
                          try {
                            const up = await apiUploadFile("/api/owner/upload?folder=logos", file);
                            setBranding((prev) => ({ ...prev, logo_url: up.url }));
                          } catch (err) {
                            alert(err.message);
                          } finally {
                            setUploadingLogo(false);
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Nombre de la barbería</label>
                    <input
                      value={branding.name}
                      onChange={(e) => setBranding({ ...branding, name: e.target.value })}
                      className="input-field"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Color principal</label>
                      <input
                        type="color"
                        value={branding.accent_color}
                        onChange={(e) => setBranding({ ...branding, accent_color: e.target.value })}
                        className="h-11 w-full rounded-xl border border-zinc-800 bg-[#111114] p-1"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Cortes para premio</label>
                      <input
                        type="number"
                        min="3"
                        max="20"
                        value={branding.loyalty_target_cuts}
                        onChange={(e) =>
                          setBranding({ ...branding, loyalty_target_cuts: e.target.value })
                        }
                        className="input-field"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">
                        WhatsApp del dueño (cierres y contacto)
                      </label>
                      <input
                        value={branding.whatsapp_phone}
                        onChange={(e) =>
                          setBranding({ ...branding, whatsapp_phone: e.target.value })
                        }
                        placeholder="573001234567"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">
                        Mín. horas para cancelar cita
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="48"
                        value={branding.cancel_min_hours}
                        onChange={(e) =>
                          setBranding({ ...branding, cancel_min_hours: e.target.value })
                        }
                        className="input-field"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Dirección</label>
                    <input
                      value={branding.address}
                      onChange={(e) => setBranding({ ...branding, address: e.target.value })}
                      className="input-field"
                    />
                  </div>

                  {/* Ubicacion GPS para aparecer en "Barberias cerca" */}
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-amber-400" /> Ubicación GPS del local
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!navigator.geolocation) {
                            alert("Tu navegador no soporta geolocalización.");
                            return;
                          }
                          navigator.geolocation.getCurrentPosition(
                            (pos) => {
                              setBranding((prev) => ({
                                ...prev,
                                latitude: Number(pos.coords.latitude.toFixed(6)),
                                longitude: Number(pos.coords.longitude.toFixed(6)),
                              }));
                            },
                            () => alert("No se pudo obtener el GPS. Verifica los permisos del navegador.")
                          );
                        }}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/25"
                      >
                        Capturar GPS actual
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="any"
                        placeholder="Latitud (ej. 6.2901)"
                        value={branding.latitude}
                        onChange={(e) => setBranding({ ...branding, latitude: e.target.value })}
                        className="input-field py-2 text-xs"
                      />
                      <input
                        type="number"
                        step="any"
                        placeholder="Longitud (ej. -75.568)"
                        value={branding.longitude}
                        onChange={(e) => setBranding({ ...branding, longitude: e.target.value })}
                        className="input-field py-2 text-xs"
                      />
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Permite que clientes cercanos encuentren tu barbería cuando otra esté llena.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Enlace de Google Maps (reseñas)
                    </label>
                    <input
                      value={branding.google_maps_url}
                      onChange={(e) =>
                        setBranding({ ...branding, google_maps_url: e.target.value })
                      }
                      placeholder="https://g.page/r/..."
                      className="input-field"
                    />
                  </div>

                  {/* Switch Bot solo en silla */}
                  <label className="flex items-start gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={branding.bot_only_when_busy}
                      onChange={(e) =>
                        setBranding({ ...branding, bot_only_when_busy: e.target.checked })
                      }
                      className="mt-1 accent-amber-500"
                    />
                    <div>
                      <p className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Bot className="h-4 w-4 text-amber-400" /> Solo responder con el Bot cuando
                        estemos En Silla
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Si lo activas, el bot únicamente contestará automáticamente cuando todos los
                        barberos activen el modo "En Silla". Si lo dejas apagado, responde 24/7.
                      </p>
                    </div>
                  </label>
                </section>

                {/* Horarios por dia de la semana */}
                <section className="card p-5 sm:p-6 space-y-4 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div>
                      <h2 className="font-bold text-base flex items-center gap-2">
                        <Clock className="h-4 w-4 text-amber-400" /> Horarios por Día de la Semana
                      </h2>
                      <p className="text-xs text-zinc-400 mt-1">
                        Define días cerrados (ej. lunes) o jornadas especiales de fines de semana.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {WEEK_DAYS.map((d) => {
                        const cfg = weeklySchedule[d.key] || {
                          closed: false,
                          open: 8,
                          close: 20,
                        };
                        return (
                          <div
                            key={d.key}
                            className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-3 py-2.5 text-xs"
                          >
                            <span className="w-20 font-semibold text-white">{d.label}</span>
                            <label className="flex items-center gap-1.5 text-zinc-400">
                              <input
                                type="checkbox"
                                checked={Boolean(cfg.closed)}
                                onChange={(e) =>
                                  setWeeklySchedule((prev) => ({
                                    ...prev,
                                    [d.key]: { ...cfg, closed: e.target.checked },
                                  }))
                                }
                                className="accent-red-500"
                              />
                              Cerrado
                            </label>
                            {!cfg.closed ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="5"
                                  max="14"
                                  value={cfg.open}
                                  onChange={(e) =>
                                    setWeeklySchedule((prev) => ({
                                      ...prev,
                                      [d.key]: { ...cfg, open: Number(e.target.value) },
                                    }))
                                  }
                                  className="w-14 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-center text-white"
                                />
                                <span className="text-zinc-500">a</span>
                                <input
                                  type="number"
                                  min="15"
                                  max="23"
                                  value={cfg.close}
                                  onChange={(e) =>
                                    setWeeklySchedule((prev) => ({
                                      ...prev,
                                      [d.key]: { ...cfg, close: Number(e.target.value) },
                                    }))
                                  }
                                  className="w-14 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-center text-white"
                                />
                                <span className="text-zinc-500">h</span>
                              </div>
                            ) : (
                              <span className="text-red-400 font-semibold pr-2">Sin atención</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button type="submit" className="btn-primary w-full py-3 mt-4">
                    Guardar Branding, Reglas y Horarios
                  </button>
                </section>
              </form>
            )}
          </>
        )}
      </main>

      {/* Modal Vista Previa Grande de Corte */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-zinc-950 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={previewPhoto.url}
              alt={previewPhoto.title}
              className="max-h-[75vh] w-full object-contain bg-black"
            />
            <div className="p-4 border-t border-zinc-800">
              <p className="font-bold text-base text-white">{previewPhoto.title}</p>
              {previewPhoto.description && (
                <p className="text-xs text-zinc-400 mt-1">{previewPhoto.description}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
