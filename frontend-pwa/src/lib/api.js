const API_BASE = import.meta.env.VITE_API_URL || "";
const TOKEN_KEY = "barberia_token";
const USER_KEY = "barberia_user";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function formatCOP(value) {
  const num = Number(value || 0);
  return "$" + num.toLocaleString("es-CO", { maximumFractionDigits: 0 });
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildWsUrl(slug) {
  if (API_BASE.startsWith("http")) {
    return API_BASE.replace(/^http/, "ws").replace(/\/$/, "") + `/ws/${slug}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/${slug}`;
}

export const getWsUrl = buildWsUrl;

export async function apiRequest(
  path,
  { method = "GET", body = undefined, auth = true, responseType = "json" } = {}
) {
  const headers = {};
  if (body !== undefined && body !== null) {
    headers["Content-Type"] = "application/json";
  }
  if (auth) {
    const token = getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
  });

  if (!resp.ok) {
    let message = `Error HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      if (Array.isArray(data.detail)) {
        message = data.detail
          .map((d) => {
            const field = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : "";
            return field ? `${field}: ${d.msg}` : d.msg;
          })
          .join("\n");
      } else if (typeof data.detail === "string") {
        message = data.detail;
      } else if (data.detail && typeof data.detail === "object") {
        message = JSON.stringify(data.detail);
      } else if (data.error) {
        message = String(data.error);
      }
    } catch {
      // ignore json parse error
    }
    if (resp.status === 401 && auth) {
      clearSession();
    }
    const err = new Error(message);
    err.status = resp.status;
    throw err;
  }

  if (resp.status === 204) return null;
  if (responseType === "blob") return resp.blob();
  return resp.json();
}

export async function apiDownloadBlob(path) {
  return apiRequest(path, { responseType: "blob" });
}

export async function apiUploadFile(path, file) {
  const token = getToken();
  const form = new FormData();
  form.append("file", file);

  const resp = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });

  if (!resp.ok) {
    let message = `Error al subir imagen (${resp.status})`;
    try {
      const data = await resp.json();
      if (typeof data.detail === "string") message = data.detail;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return resp.json();
}
