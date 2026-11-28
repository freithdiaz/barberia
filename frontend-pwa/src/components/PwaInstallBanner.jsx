import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Download, Share, X } from "lucide-react";

const DISMISS_KEY = "barberia_pwa_banner_dismissed";

function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

function detectPlatform() {
  const ua = (navigator.userAgent || "").toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  return { isIOS, isAndroid, isMobile: isIOS || isAndroid };
}

export default function PwaInstallBanner() {
  const location = useLocation();
  const [deferredPrompt, setDeferredPrompt] = useState(
    () => window.__deferredPwaPrompt || null
  );
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem(DISMISS_KEY) === "1"
  );
  const [installed, setInstalled] = useState(() => isStandaloneMode());
  const [showManualTip, setShowManualTip] = useState(false);

  useEffect(() => {
    if (window.__deferredPwaPrompt) {
      setDeferredPrompt(window.__deferredPwaPrompt);
    }

    function onReady() {
      if (window.__deferredPwaPrompt) {
        setDeferredPrompt(window.__deferredPwaPrompt);
      }
    }

    function onInstalled() {
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
      setInstalled(true);
    }

    window.addEventListener("pwa-prompt-ready", onReady);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("pwa-prompt-ready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // No mostrar en Pantalla TV ni si ya esta instalada o fue cerrada en esta sesion
  if (installed || dismissed || location.pathname.startsWith("/tv/")) {
    return null;
  }

  const { isIOS, isMobile } = detectPlatform();
  // En escritorio solo mostrar si el navegador disparo el prompt nativo;
  // en celular mostrar siempre (nativo en 1 toque si esta listo, o guia rapida si iOS / cooldown)
  if (!deferredPrompt && !isMobile) {
    return null;
  }

  async function handleInstallClick() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        window.__deferredPwaPrompt = null;
        setDeferredPrompt(null);
        setInstalled(true);
      }
      return;
    }
    setShowManualTip((prev) => !prev);
  }

  function handleDismiss() {
    sessionStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  }

  return (
    <div className="sticky top-0 z-50 border-b border-amber-500/30 bg-zinc-950/95 px-3 py-2.5 backdrop-blur-md">
      <div className="mx-auto max-w-6xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-zinc-200 min-w-0">
            <Download className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="truncate">
              Instala la app en tu celular para abrir más rápido.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="btn-primary py-1.5 px-3 text-xs whitespace-nowrap"
            >
              Instalar
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="p-1 text-zinc-400 hover:text-white"
              aria-label="Cerrar aviso de instalación"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showManualTip && !deferredPrompt && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
            {isIOS ? (
              <>
                <Share className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  En Safari toca <strong>Compartir</strong> y luego{" "}
                  <strong>Agregar a pantalla de inicio</strong>.
                </span>
              </>
            ) : (
              <span>
                En Chrome toca el menú <strong>⋮</strong> (arriba a la derecha) y elige{" "}
                <strong>Instalar aplicación</strong> o{" "}
                <strong>Agregar a pantalla principal</strong>.
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
