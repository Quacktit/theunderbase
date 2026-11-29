"use strict";

const crypto = require("crypto");
const config = require("./config");
const { HttpError } = require("./util");
const { createActor } = require("./db");

const COOKIE_NAME = config.cookieSecure ? "__Host-ug_sid" : "ug_sid";
const sha256 = value => crypto.createHash("sha256").update(value).digest("hex");

function readCookie(req) {
  const header = req.headers.cookie;
  if (!header || header.length > 4096) return "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0 && part.slice(0, idx).trim() === COOKIE_NAME) return part.slice(idx + 1).trim();
  }
  return "";
}

function setCookie(res, token) {
  const maxAge = Math.floor(config.sessionMs / 1000);
  res.append("Set-Cookie",
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.cookieSecure ? "; Secure" : ""}`);
}

function clearCookie(res) {
  res.append("Set-Cookie",
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? "; Secure" : ""}`);
}

// Creates a brand-new session for an actor. Always use a NEW token after login/register
// (session fixation protection).
function createSession(db, actorId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const csrf = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, actor_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(sha256(token), actorId, csrf, now, now + config.sessionMs);
  return { token, csrf };
}

function destroySession(db, req) {
  if (req.sess) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.sess.tokenHash);
}

// Reads the session cookie (if any). Read-only requests work without a session.
function loadSession(db) {
  const find = db.prepare(`SELECT s.token_hash, s.actor_id, s.csrf_token, s.expires_at, a.user_id
                           FROM sessions s JOIN actors a ON a.id = s.actor_id
                           WHERE s.token_hash = ? AND s.expires_at > ?`);
  const extend = db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?");
  return (req, res, next) => {
    req.sess = null;
    const token = readCookie(req);
    if (token && token.length <= 100) {
      const row = find.get(sha256(token), Date.now());
      if (row) {
        req.sess = { tokenHash: row.token_hash, actorId: row.actor_id, csrf: row.csrf_token, userId: row.user_id };
        if (row.expires_at - Date.now() < config.sessionMs / 2) {      // sliding expiry
          extend.run(Date.now() + config.sessionMs, row.token_hash);
          setCookie(res, token);
        }
      }
    }
    next();
  };
}

// GET /csrf: the only place a guest session is created.
function ensureSession(db, req, res) {
  if (req.sess) return req.sess;
  const actorId = createActor(db);
  const { token, csrf } = createSession(db, actorId);
  setCookie(res, token);
  req.sess = { tokenHash: sha256(token), actorId, csrf, userId: null };
  return req.sess;
}

// Blocks cross-site requests: Origin must match, and the CSRF token must match the session.
function csrfGuard(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && origin !== config.appOrigin) return next(new HttpError(403, "bad_origin"));
  if (!req.sess) return next(new HttpError(403, "csrf"));
  const sent = req.headers["x-csrf-token"];
  if (typeof sent !== "string" || sent.length !== req.sess.csrf.length) return next(new HttpError(403, "csrf"));
  if (!crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(req.sess.csrf))) return next(new HttpError(403, "csrf"));
  next();
}

function requireSession(req, res, next) {
  if (!req.sess) return next(new HttpError(403, "csrf"));
  next();
}

const hmac = value => crypto.createHmac("sha256", config.secret).update(value).digest("hex");

module.exports = { loadSession, ensureSession, csrfGuard, requireSession, createSession, destroySession, setCookie, clearCookie, hmac };
