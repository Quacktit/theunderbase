"use strict";

(() => {
  const UG = (window.UG = window.UG || {});

  /* Anti-clickjacking fallback. Real protection = frame-ancestors header on your server. */
  if (window.top !== window.self) {
    document.documentElement.hidden = true;
    UG.blocked = true;
    try { window.top.location = window.location.href; } catch (_) { /* ignore */ }
  }

  const $ = id => document.getElementById(id);

  function escapeHTML(value) {
    return String(value).replace(/[&<>"'`]/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;",
      '"': "&quot;", "'": "&#39;", "`": "&#96;"
    })[char]);
  }

  // Strips control characters and invisible / bidi-override characters (text spoofing)
  function cleanText(value, max) {
    return String(value == null ? "" : value)
      .normalize("NFC")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
      .trim()
      .slice(0, max);
  }

  function clampInt(value, min, max, fallback) {
    return Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
  }

  // IDs coming from the server are untrusted: letters, digits, "_" and "-" only.
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  function validId(value) {
    return (typeof value === "string" || typeof value === "number") && ID_RE.test(String(value));
  }

  function timeAgo(ms) {
    const m = Math.floor((Date.now() - ms) / 60000);
    if (m < 1) return "Just now";
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
    const d = Math.floor(h / 24);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  }

  let toastTimer;
  function toast(message) {
    const el = $("toast");
    if (!el) return;
    el.textContent = String(message).slice(0, 200);   // textContent: never parsed as HTML
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  UG.util = Object.freeze({ $, escapeHTML, cleanText, clampInt, validId, timeAgo, toast });
})();
