// Imagenes editoriales de barberia (Unsplash HD optimizadas para movil y desktop)

export const CINEMATIC_FRAMES = [
  {
    url: "https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=1600&q=80",
    caption: "Precisión de navaja y estilo urbano",
  },
  {
    url: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1600&q=80",
    caption: "Ambiente clásico, experiencia moderna",
  },
  {
    url: "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1600&q=80",
    caption: "Fade limpio y perfilado a detalle",
  },
  {
    url: "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=1600&q=80",
    caption: "Tu silla lista sin esperas innecesarias",
  },
];

export const SERVICE_IMAGES = {
  combo:
    "https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=600&q=80",
  barba:
    "https://images.unsplash.com/photo-1621607512214-68297480165e?auto=format&fit=crop&w=600&q=80",
  corte:
    "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=600&q=80",
  cejas:
    "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=600&q=80",
};

export const BARBER_AVATARS = [
  "https://images.unsplash.com/photo-1618077360395-f3068be8e001?auto=format&fit=crop&w=400&q=80",
  "https://images.unsplash.com/photo-1534030347209-467a5b0ad3e6?auto=format&fit=crop&w=400&q=80",
  "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80",
  "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80",
];

export function getServiceImage(service) {
  if (service?.image_url) return service.image_url;
  const name = (service?.name || "").toLowerCase();
  if (service?.is_combo || name.includes("combo")) return SERVICE_IMAGES.combo;
  if (name.includes("barba")) return SERVICE_IMAGES.barba;
  if (name.includes("ceja")) return SERVICE_IMAGES.cejas;
  return SERVICE_IMAGES.corte;
}

export function getBarberAvatar(barber, index = 0) {
  if (barber?.avatar_url) return barber.avatar_url;
  return BARBER_AVATARS[index % BARBER_AVATARS.length];
}
