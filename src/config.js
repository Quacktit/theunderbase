"use strict";

const path = require("path");

// Load ".env" if it exists (Node 20.12+). Real environment variables always win.
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch (_) { /* no .env file */ }

const env = process.env;
const prod = env.NODE_ENV === "production";

function int(name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
}

const port = int("PORT", 3000, 0, 65535);

const config = {
  prod,
  port,
  host: env.HOST || "127.0.0.1",
  appOrigin: (env.APP_ORIGIN || `http://localhost:${port}`).replace(/\/+$/, ""),
  secret: env.SESSION_SECRET || (prod ? "" : "dev-only-secret-do-not-use-in-production-0123456789"),
  dbFile: path.resolve(env.DB_FILE || path.join(__dirname, "..", "data", "underground.db")),
  publicDir: path.resolve(env.PUBLIC_DIR || path.join(__dirname, "..", "public")),
  trustProxy: int("TRUST_PROXY", 0, 0, 10),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : prod,
  sessionMs: 30 * 24 * 3600 * 1000,
  pageSize: 20,
  limits: { title: 140, body: 5000, search: 100, comment: 1000, email: 254 },
  ai: {
    provider: (env.AI_PROVIDER || "none").toLowerCase(),
    key: env.AI_API_KEY || "",
    model: env.AI_MODEL || ""
  },
  categories: Object.freeze(["General", "Confession", "Academics", "Clinical", "Campus Life", "Campus Concern", "Events"])
};

if (prod && config.secret.length < 32) {
  throw new Error("SESSION_SECRET must be set to a random string of at least 32 characters in production.");
}
if (prod && !/^https:\/\//.test(config.appOrigin)) {
  throw new Error("APP_ORIGIN must start with https:// in production.");
}
if (!["none", "anthropic", "openai"].includes(config.ai.provider)) {
  throw new Error("AI_PROVIDER must be none, anthropic or openai.");
}
if (config.ai.provider !== "none" && (!config.ai.key || !config.ai.model)) {
  throw new Error("AI_API_KEY and AI_MODEL are required when AI_PROVIDER is not none.");
}

module.exports = Object.freeze(config);
