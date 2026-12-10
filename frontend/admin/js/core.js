// Admin panel core: session, API calls, navigation and shared helpers.
// Each screen lives in its own file and registers itself with Admin.route().
const Admin = (() => {
  const API_BASE = "/api";
  const TOKEN_KEY = "kalakari-admin-session";
  const routes = [];
  const $ = (selector, root = document) => root.querySelector(selector);

  // ---------- formatting ----------
  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const formatPrice = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const dayFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const formatDate = (value) => (value ? dateFormat.format(new Date(value)) : "");
  const formatDay = (value) => (value ? dayFormat.format(new Date(value)) : "");

  const STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered", "Cancelled"];
  const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];
  const PAYMENT_LABELS = { pending: "Not paid", paid: "Paid", failed: "Failed", refunded: "Refunded" };
  const METHOD_LABELS = { cod: "Cash on delivery", upi: "UPI", online: "Online" };

  const statusBadge = (status) => `<span class="badge status-${escapeHtml(String(status).toLowerCase())}">${escapeHtml(status)}</span>`;
  const paymentBadge = (order) =>
    `<span class="badge payment-${escapeHtml(order.paymentStatus)}">${escapeHtml(PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus)}${order.paymentMethod ? ` · ${escapeHtml(order.paymentMethod === "cod" ? "COD" : METHOD_LABELS[order.paymentMethod] || order.paymentMethod)}` : ""}</span>`;
  const whatsappUrl = (phone, text = "") => `https://wa.me/91${String(phone || "").replace(/\D/g, "").slice(-10)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

  // ---------- session ----------
  function session() {
    try {
      return JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null");
    } catch {
      return null;
    }
  }
  const saveSession = (value) => (value ? sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value)) : sessionStorage.removeItem(TOKEN_KEY));

  let refreshing = null;
  /** Supabase sessions last an hour; swap the refresh token for a new one instead of logging the owner out. */
  async function refreshSession() {
    const current = session();
    if (!current?.refreshToken) return false;
    refreshing =
      refreshing ||
      fetch(`${API_BASE}/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: current.refreshToken }) })
        .then(async (response) => {
          if (!response.ok) return false;
          const result = await response.json();
          saveSession({ token: result.token, refreshToken: result.refreshToken, user: result.user });
          return true;
        })
        .catch(() => false)
        .finally(() => {
          refreshing = null;
        });
    return refreshing;
  }

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function api(path, { method = "GET", body, retry = true } = {}) {
    const token = session()?.token;
    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers: { accept: "application/json", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "Can’t reach the server. Check your internet connection and try again.");
    }
    if (response.status === 401 && retry && token) {
      if (await refreshSession()) return api(path, { method, body, retry: false });
      signedOut("Your session has ended. Please log in again.");
      throw new ApiError(401, "Please log in again.");
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, result?.error?.message || "Something went wrong. Please try again.");
    return result;
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(message, tone = "") {
    const element = $("#admin-toast");
    element.textContent = message;
    element.className = `toast show ${tone}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("show"), 3000);
  }

  // ---------- routing ----------
  /** Registers a screen. Patterns look like "orders" or "orders/:id"; the handler gets params and the query. */
  function route(pattern, handler, { nav = pattern.split("/")[0] } = {}) {
    const names = [];
    const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, name) => (names.push(name), "([^/]+)"))}$`);
    routes.push({ regex, names, handler, nav });
  }

  const view = () => $("#view");
  let renderToken = 0;

  async function render() {
    const hash = window.location.hash.replace(/^#\/?/, "");
    const [path, search = ""] = hash.split("?");
    const query = new URLSearchParams(search);
    const match = routes.map((item) => ({ item, found: item.regex.exec(path) })).find(({ found }) => found);
    if (!match) return go("");
    const params = Object.fromEntries(match.item.names.map((name, index) => [name, decodeURIComponent(match.found[index + 1])]));
    document.querySelectorAll(".admin-nav a").forEach((link) => link.toggleAttribute("aria-current", link.dataset.nav === match.item.nav));
    document.body.classList.remove("nav-open");
    const token = ++renderToken;
    view().innerHTML = '<p class="loading">Loading…</p>';
    window.scrollTo(0, 0);
    try {
      // `isCurrent` lets a screen skip rendering if the owner has already moved on.
      await match.item.handler({ params, query, isCurrent: () => token === renderToken });
    } catch (caught) {
      if (token !== renderToken || caught.status === 401) return;
      view().innerHTML = `<div class="panel error-panel"><h2>That didn’t load</h2><p>${escapeHtml(caught.message)}</p><button class="button button-dark" type="button" data-retry>Try again</button></div>`;
      view().querySelector("[data-retry]").addEventListener("click", render);
    }
  }

  const go = (path) => {
    const next = `#/${path}`;
    if (window.location.hash === next) render();
    else window.location.hash = next;
  };

  /** Updates the URL query (filters) without adding a history entry for every keystroke. */
  function setQuery(path, values) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
    const next = `#/${path}${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState(null, "", next);
  }

  // ---------- sign in / out ----------
  function showApp(user) {
    $("#login-view").hidden = true;
    $("#app-view").hidden = false;
    $("#admin-user").textContent = user?.name || user?.email || "";
    if (!routes.length) return;
    render();
  }

  function signedOut(message = "") {
    saveSession(null);
    $("#app-view").hidden = true;
    $("#login-view").hidden = false;
    $("#login-error").textContent = message;
  }

  async function login(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector("button[type=submit]");
    $("#login-error").textContent = "";
    button.disabled = true;
    try {
      const result = await api("/auth/login", { method: "POST", body: { identifier: form.identifier.value.trim(), password: form.password.value }, retry: false });
      if (result.user?.role !== "admin") {
        await api("/auth/logout", { method: "POST", retry: false }).catch(() => {});
        throw new ApiError(403, "This account is not an admin.");
      }
      saveSession({ token: result.token, refreshToken: result.refreshToken || null, user: result.user });
      form.password.value = "";
      if (!window.location.hash || window.location.hash === "#") window.location.hash = "#/";
      showApp(result.user);
    } catch (caught) {
      $("#login-error").textContent = caught.message;
    } finally {
      button.disabled = false;
    }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST", retry: false }).catch(() => {});
    signedOut();
  }

  async function requestReset() {
    const identifier = $("#login-form").identifier.value.trim();
    if (!identifier) {
      $("#login-error").textContent = "Enter your email or user ID first, then press “Forgot password?”.";
      return;
    }
    try {
      const result = await api("/auth/reset/request", { method: "POST", body: { identifier }, retry: false });
      if (result.resetToken) {
        // Testing store only: there is no email, so go straight to choosing a new password.
        showResetForm(result.resetToken, "Testing mode: choose a new password.");
      } else {
        $("#login-error").textContent = "";
        $("#login-message").textContent = "If that account exists, we’ve emailed a link to reset the password.";
      }
    } catch (caught) {
      $("#login-error").textContent = caught.message;
    }
  }

  function showResetForm(resetToken, message = "") {
    $("#login-form").hidden = true;
    const form = $("#reset-form");
    form.hidden = false;
    form.dataset.token = resetToken;
    $("#reset-message").textContent = message;
    form.password.focus();
  }

  async function confirmReset(event) {
    event.preventDefault();
    const form = event.target;
    if (form.password.value.length < 8) {
      $("#reset-message").textContent = "Use at least 8 characters.";
      return;
    }
    if (form.password.value !== form.confirm.value) {
      $("#reset-message").textContent = "The two passwords don’t match.";
      return;
    }
    try {
      await api("/auth/reset/confirm", { method: "POST", body: { resetToken: form.dataset.token, password: form.password.value }, retry: false });
      form.reset();
      form.hidden = true;
      $("#login-form").hidden = false;
      $("#login-message").textContent = "Password changed. You can log in now.";
      window.history.replaceState(null, "", window.location.pathname);
    } catch (caught) {
      $("#reset-message").textContent = caught.message;
    }
  }

  async function start() {
    $("#login-form").addEventListener("submit", login);
    $("#reset-form").addEventListener("submit", confirmReset);
    $("#forgot-button").addEventListener("click", requestReset);
    $("#logout-button").addEventListener("click", logout);
    $("#nav-toggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
    window.addEventListener("hashchange", () => session() && render());

    fetch(`${API_BASE}/health`)
      .then((response) => response.json())
      .then((health) => {
        if (health.mode === "testing") document.body.classList.add("testing-mode");
      })
      .catch(() => {});

    // The password reset email links back here with the recovery token in the URL hash (Supabase).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (hash.get("type") === "recovery" && hash.get("access_token")) {
      signedOut();
      showResetForm(hash.get("access_token"), "Choose a new password for your account.");
      return;
    }

    const current = session();
    if (!current?.token) return signedOut();
    try {
      const { user } = await api("/auth/me");
      if (user.role !== "admin") return signedOut("This account is not an admin.");
      showApp(user);
    } catch (caught) {
      if (caught.status !== 401) signedOut(caught.message);
    }
  }

  document.addEventListener("DOMContentLoaded", start);

  return { $, api, ApiError, escapeHtml, formatPrice, formatDate, formatDay, statusBadge, paymentBadge, whatsappUrl, route, go, setQuery, render, view, toast, session, STATUSES, PAYMENT_STATUSES, PAYMENT_LABELS, METHOD_LABELS };
})();
