import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Captura global del evento de instalacion PWA para que no se pierda antes de montar React
window.__deferredPwaPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__deferredPwaPrompt = e;
  window.dispatchEvent(new Event("pwa-prompt-ready"));
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
