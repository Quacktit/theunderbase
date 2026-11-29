"use strict";

const express = require("express");
const helmet = require("helmet");
const config = require("./config");
const limiters = require("./limiters");
const { HttpError } = require("./util");
const { loadSession, ensureSession, csrfGuard } = require("./session");

function createApp(db) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  /* ---------------------------- Security headers ---------------------------- */
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'none'"],
        "script-src": ["'self'"],
        "style-src": ["'self'", "https://fonts.googleapis.com"],
        "font-src": ["https://fonts.gstatic.com"],
        "img-src": ["'self'", "data:"],
        "connect-src": ["'self'"],
        "manifest-src": ["'self'"],
        "base-uri": ["'none'"],
        "form-action": ["'none'"],
        "object-src": ["'none'"],
        "frame-ancestors": ["'none'"]
      }
    },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-origin" },
    frameguard: { action: "deny" },
    strictTransportSecurity: config.prod ? { maxAge: 31536000, includeSubDomains: true } : false
  }));
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    next();
  });

  /* ---------------------------- API ---------------------------- */
  app.use("/api", (req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  app.use("/api", limiters.api);
  app.use("/api", express.json({ limit: "20kb", strict: true }));
  app.use("/api", loadSession(db));
  app.use("/api", csrfGuard);

  app.get("/api/csrf", limiters.csrf, (req, res) => {
    const sess = ensureSession(db, req, res);
    res.json({ token: sess.csrf });
  });

  app.use("/api", require("./routes/posts")(db));
  app.use("/api", require("./routes/me")(db));
  app.use("/api", require("./routes/auth")(db));
  app.use("/api", (req, res) => res.status(404).json({ error: "not_found" }));

  /* ---------------------------- Static frontend ---------------------------- */
  app.use(express.static(config.publicDir, {
    dotfiles: "ignore",
    index: "index.html",
    maxAge: config.prod ? "1h" : 0,
    setHeaders: (res, filePath) => { if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-cache"); }
  }));
  app.use((req, res) => res.status(404).type("text/plain").send("Not found"));

  /* ---------------------------- Errors ---------------------------- */
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      const body = { error: err.code };
      if (err.userMessage) body.message = err.userMessage;
      return res.status(err.status).json(body);
    }
    if (err && err.type === "entity.parse.failed") return res.status(400).json({ error: "bad_json" });
    if (err && err.type === "entity.too.large") return res.status(413).json({ error: "too_large" });
    console.error("Unhandled error:", err && err.message ? err.message : err);   // never log request bodies
    res.status(500).json({ error: "server_error" });
  });

  return app;
}

module.exports = { createApp };
