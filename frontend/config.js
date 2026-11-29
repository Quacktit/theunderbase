"use strict";

/* ------------------------------------------------------------------
   CONFIG - the only file you edit to switch between demo and backend.

   mode: "demo"  -> everything runs in this browser tab (sessionStorage).
         "api"   -> every action calls YOUR backend (see API.md).

   apiBase: where your backend lives. A same-origin path ("/api") is the
   safest option because the session cookie and CSRF protection then work
   without any cross-origin (CORS) setup.

   Never put API keys (AI provider, database, etc.) in any file here.
   Everything in /js is public. Secrets belong on the server only.
------------------------------------------------------------------ */
window.UG = window.UG || {};
window.UG.config = Object.freeze({
  mode: "demo",
  apiBase: "/api",
  requestTimeoutMs: 8000,

  // These limits are for a friendlier UI. The SERVER must enforce them again.
  maxTitle: 140,
  maxBody: 5000,
  maxSearch: 100,
  postCooldownMs: 20000,
  maxPostsPerSession: 20,   // demo mode only

  categories: Object.freeze([
    "General", "Confession", "Academics", "Clinical",
    "Campus Life", "Campus Concern", "Events"
  ])
});
