import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Download,
  Megaphone,
  MessageSquare,
  Palette,
  QrCode,
  RefreshCw,
  Scissors,
  Users,
} from 'lucide-react';
import PrivateHeader from '../components/PrivateHeader';
import { apiDownloadBlob, apiRequest, formatCOP } from '../lib/api';

export default function OwnerPage() {
  const [tab, setTab] = useState('whatsapp'); // whatsapp | catalog | broadcast | reports | branding
  const [shop, setShop] = useState(null);
  const [waStatus, setWaStatus] = useState(null);
  const [barbers, setBarbers] = useState([]);
  const [services, setServices] = useState([]);
  const [products, setProducts] = useState([]);
  const [promos, setPromos] = useState([]);
  const [commissions, setCommissions] = useState([]);
  const [heatmap, setHeatmap] = useState([]);
  const [feedback, setFeedback] = useState('');

  // Formularios
  const [newBarber, setNewBarber] = useState({
    name: '',
    email: '',
    password: '',
    specialty: '',
    commission_rate: '0.5',
  });
  const [newService, setNewService] = useState({
    name: '',
    price_cop: '22000',
    duration_min: '30',
    is_combo: false,
  });
  const [newProduct, setNewProduct] = useState({ name: '', price_cop: '18000', stock: '10' });
  const [newPromo, setNewPromo] = useState({ title: '', discount_text: '20% OFF', description: '' });
  const [broadcastMsg, setBroadcastMsg] = useState(
    '{Hola|Qué más} {nombre}! Esta semana tenemos promo especial en corte + barba. Responde 1 para agendar.'
  );
  const [branding, setBranding] = useState({
    name: '',
    accent_color: '#F59E0B',
    address: '',
    google_maps_url: '',
    loyalty_target_cuts: 8,
  });

  const loadShopAndWa = async () => {
    try {
      const s = await apiRequest('/api/owner/shop');
      setShop(s);
      setBranding({
        name: s.name || '',
        accent_color: s.accent_color || '#F59E0B',
        address: s.address || '',
        google_maps_url: s.google_maps_url || '',
        loyalty_target_cuts: s.loyalty_target_cuts || 8,
      });
      const wa = await apiRequest('/api/owner/whatsapp/status').catch(() => null);
      setWaStatus(wa);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const loadCatalog = async () => {
    try {
      const [b, s, p, pr] = await Promise.all([
        apiRequest('/api/owner/barbers'),
        apiRequest('/api/owner/services'),
        apiRequest('/api/owner/products'),
        apiRequest('/api/owner/promotions'),
      ]);
      setBarbers(b);
      setServices(s);
      setProducts(p);
      setPromos(pr);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const loadReports = async () => {
    try {
      const [c, h] = await Promise.all([
        apiRequest('/api/owner/reports/commissions'),
        apiRequest('/api/owner/reports/dead-hours'),
      ]);
      setCommissions(c.commissions || []);
      setHeatmap(h.heatmap || []);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  useEffect(() => {
    loadShopAndWa();
    loadCatalog();
    loadReports();
  }, []);

  const connectWa = async () => {
    setFeedback('Iniciando sesión de WhatsApp...');
    try {
      const res = await apiRequest('/api/owner/whatsapp/connect', { method: 'POST' });
      setWaStatus(res);
      setFeedback('Sesión iniciada. Si aún no aparece el QR, pulsa "Actualizar estado" en 2 segundos.');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const refreshWa = async () => {
    try {
      const res = await apiRequest('/api/owner/whatsapp/status');
      setWaStatus(res);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const disconnectWa = async () => {
    if (!window.confirm('¿Desconectar el WhatsApp de esta barbería?')) return;
    try {
      await apiRequest('/api/owner/whatsapp/disconnect', { method: 'DELETE' });
      setWaStatus({ status: 'disconnected' });
      setFeedback('WhatsApp desconectado.');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const downloadQrPoster = async () => {
    try {
      const blob = await apiDownloadBlob('/api/owner/qr-poster');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `qr-${shop?.slug || 'barberia'}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const createBarber = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/barbers', {
        method: 'POST',
        body: { ...newBarber, commission_rate: Number(newBarber.commission_rate) },
      });
      setNewBarber({ name: '', email: '', password: '', specialty: '', commission_rate: '0.5' });
      setFeedback('Barbero creado correctamente.');
      loadCatalog();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const createService = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/services', {
        method: 'POST',
        body: {
          ...newService,
          price_cop: Number(newService.price_cop),
          duration_min: Number(newService.duration_min),
        },
      });
      setNewService({ name: '', price_cop: '22000', duration_min: '30', is_combo: false });
      setFeedback('Servicio agregado.');
      loadCatalog();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const createProduct = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/products', {
        method: 'POST',
        body: {
          ...newProduct,
          price_cop: Number(newProduct.price_cop),
          stock: Number(newProduct.stock),
        },
      });
      setNewProduct({ name: '', price_cop: '18000', stock: '10' });
      setFeedback('Producto agregado al Mini POS.');
      loadCatalog();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const createPromo = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/promotions', { method: 'POST', body: newPromo });
      setNewPromo({ title: '', discount_text: '20% OFF', description: '' });
      setFeedback('Promoción publicada.');
      loadCatalog();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const sendBroadcast = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/owner/broadcast/enqueue', {
        method: 'POST',
        body: { message: broadcastMsg },
      });
      setFeedback(
        `Campaña encolada para ${res.queued_recipients} cliente(s). El Worker la enviará con pausas anti-bloqueo.`
      );
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const saveBranding = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/owner/shop/branding', {
        method: 'PATCH',
        body: {
          ...branding,
          loyalty_target_cuts: Number(branding.loyalty_target_cuts),
        },
      });
      setShop(res);
      setFeedback('Branding y configuración guardados.');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 pb-12 text-zinc-100">
      <PrivateHeader
        title={shop?.name || 'Panel del Dueño'}
        subtitle={shop ? `Plan ${shop.plan} · Estado: ${shop.status}` : 'Administración'}
        extraLinks={[
          { to: '/barber', label: 'Agenda / Silla' },
          ...(shop ? [{ to: `/b/${shop.slug}`, label: 'Ver PWA' }] : []),
        ]}
      />

      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-5">
        {feedback && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        {/* Navegacion por tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[
            { id: 'whatsapp', label: 'WhatsApp & QR', icon: MessageSquare },
            { id: 'catalog', label: 'Equipo & Catálogo', icon: Scissors },
            { id: 'broadcast', label: 'Difusión Masiva', icon: Megaphone },
            { id: 'reports', label: 'Comisiones & Horas', icon: BarChart3 },
            { id: 'branding', label: 'Mi Marca', icon: Palette },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-amber-500 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: WHATSAPP Y QR IMPRIMIBLE */}
        {tab === 'whatsapp' && (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Bot de WhatsApp</h2>
                <span className="rounded-full bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-amber-400">
                  {waStatus?.status || shop?.wa_status || 'disconnected'}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Vincula el WhatsApp de la barbería escaneando el código QR como Dispositivo Vinculado.
              </p>

              {waStatus?.qrDataUrl && (
                <div className="flex flex-col items-center rounded-2xl bg-white p-4">
                  <img src={waStatus.qrDataUrl} alt="QR WhatsApp" className="h-52 w-52" />
                  <p className="mt-2 text-xs font-semibold text-zinc-800">
                    Escanea desde WhatsApp → Dispositivos vinculados
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={connectWa}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950"
                >
                  Conectar / Generar QR
                </button>
                <button
                  onClick={refreshWa}
                  className="flex items-center gap-1 rounded-xl border border-zinc-700 px-3 py-2 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Actualizar estado
                </button>
                <button
                  onClick={disconnectWa}
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
                >
                  Desconectar
                </button>
              </div>
            </section>

            <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <QrCode className="h-5 w-5 text-amber-400" />
                Enlace público y QR para el espejo
              </h2>
              <p className="text-xs text-zinc-400">
                Imprime este QR y pégalo en los espejos o la vitrina para que tus clientes reserven y
                tomen turno sin descargar nada.
              </p>
              {shop && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs font-mono text-amber-400">
                  {window.location.origin}/b/{shop.slug}
                </div>
              )}
              <div className="flex gap-2">
                <button
                  onClick={downloadQrPoster}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950"
                >
                  <Download className="h-4 w-4" />
                  Descargar QR PNG
                </button>
                {shop && (
                  <Link
                    to={`/b/${shop.slug}`}
                    className="rounded-xl border border-zinc-700 px-4 py-2.5 text-xs font-semibold"
                  >
                    Abrir vista cliente
                  </Link>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: EQUIPO Y CATALOGO */}
        {tab === 'catalog' && (
          <div className="grid gap-5 md:grid-cols-2">
            {/* Barberos */}
            <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Users className="h-4 w-4 text-amber-400" /> Equipo de Barberos ({barbers.length})
              </h2>
              <form onSubmit={createBarber} className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Nombre"
                  value={newBarber.name}
                  onChange={(e) => setNewBarber({ ...newBarber, name: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="email"
                  placeholder="Correo"
                  value={newBarber.email}
                  onChange={(e) => setNewBarber({ ...newBarber, email: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="password"
                  placeholder="Clave (min 6)"
                  value={newBarber.password}
                  onChange={(e) => setNewBarber({ ...newBarber, password: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  placeholder="Comisión (ej 0.5)"
                  value={newBarber.commission_rate}
                  onChange={(e) => setNewBarber({ ...newBarber, commission_rate: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="col-span-2 rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950"
                >
                  Agregar barbero
                </button>
              </form>
              <div className="space-y-1.5">
                {barbers.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{b.name}</strong> ({b.role})
                    </span>
                    <span className="text-amber-400">{Math.round(b.commission_rate * 100)}%</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Servicios */}
            <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="text-sm font-bold">Servicios ({services.length})</h2>
              <form onSubmit={createService} className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Nombre del corte"
                  value={newService.name}
                  onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                  className="col-span-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  placeholder="Precio COP"
                  value={newService.price_cop}
                  onChange={(e) => setNewService({ ...newService, price_cop: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  placeholder="Minutos"
                  value={newService.duration_min}
                  onChange={(e) => setNewService({ ...newService, duration_min: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="col-span-2 rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950"
                >
                  Agregar servicio
                </button>
              </form>
              <div className="space-y-1.5">
                {services.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <span>
                      {s.name} ({s.duration_min}m)
                    </span>
                    <span className="font-bold text-amber-400">{formatCOP(s.price_cop)}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Productos Mini POS */}
            <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="text-sm font-bold">Productos Mini POS ({products.length})</h2>
              <form onSubmit={createProduct} className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Ej: Cera mate"
                  value={newProduct.name}
                  onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  placeholder="Precio"
                  value={newProduct.price_cop}
                  onChange={(e) => setNewProduct({ ...newProduct, price_cop: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  placeholder="Stock"
                  value={newProduct.stock}
                  onChange={(e) => setNewProduct({ ...newProduct, stock: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="col-span-3 rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950"
                >
                  Agregar producto
                </button>
              </form>
              <div className="space-y-1.5">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <span>
                      {p.name} (Stock: {p.stock})
                    </span>
                    <span className="text-amber-400">{formatCOP(p.price_cop)}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Promociones */}
            <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="text-sm font-bold">Promociones ({promos.length})</h2>
              <form onSubmit={createPromo} className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Título promo"
                  value={newPromo.title}
                  onChange={(e) => setNewPromo({ ...newPromo, title: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  placeholder="Etiqueta (ej: 20% OFF)"
                  value={newPromo.discount_text}
                  onChange={(e) => setNewPromo({ ...newPromo, discount_text: e.target.value })}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <input
                  placeholder="Descripción breve"
                  value={newPromo.description}
                  onChange={(e) => setNewPromo({ ...newPromo, description: e.target.value })}
                  className="col-span-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="col-span-2 rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950"
                >
                  Publicar promoción
                </button>
              </form>
              <div className="space-y-1.5">
                {promos.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <span>{p.title}</span>
                    <span className="text-amber-400">{p.discount_text}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: DIFUSION MASIVA */}
        {tab === 'broadcast' && (
          <form
            onSubmit={sendBroadcast}
            className="max-w-xl space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5"
          >
            <h2 className="text-base font-bold">Campaña masiva anti-bloqueo (WhatsApp)</h2>
            <p className="text-xs text-zinc-400">
              Usa <code>{'{nombre}'}</code> para personalizar con el nombre del cliente y{' '}
              <code>{'{Hola|Qué más}'}</code> para variar el saludo. El Worker enviará 1 mensaje cada
              10–20 segundos.
            </p>
            <textarea
              required
              rows={4}
              value={broadcastMsg}
              onChange={(e) => setBroadcastMsg(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-zinc-950"
            >
              Encolar campaña en el Worker
            </button>
          </form>
        )}

        {/* TAB 4: COMISIONES Y HORAS MUERTAS */}
        {tab === 'reports' && (
          <div className="space-y-5">
            <section className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="mb-3 text-sm font-bold">Liquidación automática de comisiones</h2>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="py-2">Barbero</th>
                    <th className="py-2">%</th>
                    <th className="py-2">Cortes</th>
                    <th className="py-2">Bruto</th>
                    <th className="py-2">Pago Barbero</th>
                    <th className="py-2">Neto Casa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {commissions.map((c) => (
                    <tr key={c.barber_id}>
                      <td className="py-2.5 font-semibold">{c.barber_name}</td>
                      <td className="py-2.5">{Math.round(c.commission_rate * 100)}%</td>
                      <td className="py-2.5">{c.services_count}</td>
                      <td className="py-2.5">{formatCOP(c.gross_cop)}</td>
                      <td className="py-2.5 font-bold text-emerald-400">
                        {formatCOP(c.barber_payout_cop)}
                      </td>
                      <td className="py-2.5 font-bold text-amber-400">
                        {formatCOP(c.shop_net_cop)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <h2 className="mb-3 text-sm font-bold">Mapa de horas muertas (citas por día y hora)</h2>
              <div className="space-y-2">
                {heatmap.map((row) => (
                  <div key={row.day} className="flex items-center gap-2 text-[11px]">
                    <span className="w-8 font-bold text-zinc-400">{row.day}</span>
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(row.hours).map(([hr, count]) => (
                        <span
                          key={hr}
                          title={`${row.day} ${hr}: ${count} citas`}
                          className={`rounded px-1.5 py-1 ${
                            count === 0
                              ? 'bg-zinc-950 text-zinc-600'
                              : count < 3
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-amber-500 text-zinc-950 font-bold'
                          }`}
                        >
                          {hr.slice(0, 2)}h:{count}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: BRANDING */}
        {tab === 'branding' && (
          <form
            onSubmit={saveBranding}
            className="max-w-lg space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5"
          >
            <h2 className="text-base font-bold">Personalización de tu barbería</h2>
            <input
              placeholder="Nombre comercial"
              value={branding.name}
              onChange={(e) => setBranding({ ...branding, name: e.target.value })}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
            />
            <input
              placeholder="Dirección"
              value={branding.address}
              onChange={(e) => setBranding({ ...branding, address: e.target.value })}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
            />
            <input
              placeholder="Enlace de reseñas Google Maps"
              value={branding.google_maps_url}
              onChange={(e) => setBranding({ ...branding, google_maps_url: e.target.value })}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400">Color acento</label>
                <input
                  type="color"
                  value={branding.accent_color}
                  onChange={(e) => setBranding({ ...branding, accent_color: e.target.value })}
                  className="mt-1 h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-1"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Cortes para premio (sellos)</label>
                <input
                  type="number"
                  min="3"
                  max="20"
                  value={branding.loyalty_target_cuts}
                  onChange={(e) =>
                    setBranding({ ...branding, loyalty_target_cuts: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-zinc-950"
            >
              Guardar cambios
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
