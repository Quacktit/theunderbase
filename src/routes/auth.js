"use strict";

const crypto = require("crypto");
const util = require("util");
const express = require("express");
const config = require("../config");
const limiters = require("../limiters");
const { newId, createActor } = require("../db");
const { requireSession, createSession, destroySession, setCookie, hmac } = require("../session");
const { HttpError, assertKeys, cleanText } = require("../util");

const scrypt = util.promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const COMMON = new Set(["password", "password123", "1234567890", "12345678910", "qwertyuiop", "iloveyou123", "0123456789", "abcdefghij"]);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, 64, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length,
    { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

function readCredentials(body) {
  assertKeys(body, ["email", "password"]);
  if (typeof body.email !== "string" || typeof body.password !== "string") throw new HttpError(400, "bad_credentials", "Enter your email and password.");
  const email = cleanText(body.email, config.limits.email).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, "bad_email", "Enter a valid email address.");
  if (body.password.length > 128) throw new HttpError(400, "bad_password", "Password is too long.");
  return { email, password: body.password };
}

module.exports = function authRouter(db) {
  const router = express.Router();
  let dummyHash = null;                         // used so unknown emails take as long as real ones
  const dummy = async () => (dummyHash = dummyHash || await hashPassword(crypto.randomBytes(16).toString("hex")));

  // Brute-force protection per email (in memory; use a shared store if you run several servers)
  const failures = new Map();
  const locked = key => { const f = failures.get(key); return !!f && f.count >= 8 && Date.now() - f.first < 15 * 60 * 1000; };
  const fail = key => {
    const f = failures.get(key);
    if (!f || Date.now() - f.first > 15 * 60 * 1000) failures.set(key, { count: 1, first: Date.now() });
    else f.count++;
  };
  setInterval(() => { const now = Date.now(); for (const [k, f] of failures) if (now - f.first > 15 * 60 * 1000) failures.delete(k); }, 10 * 60 * 1000).unref();

  function startSession(req, res, actorId) {
    destroySession(db, req);                                  // old token dies
    const { token, csrf } = createSession(db, actorId);       // brand-new token
    setCookie(res, token);
    req.sess = null;
    return csrf;
  }

  router.post("/auth/register", limiters.auth, requireSession, async (req, res) => {
    const { email, password } = readCredentials(req.body);
    if (password.length < 10) throw new HttpError(400, "weak_password", "Use a password of at least 10 characters.");
    if (password.toLowerCase() === email || COMMON.has(password.toLowerCase())) throw new HttpError(400, "weak_password", "Choose a stronger password.");

    const emailHash = hmac("email:" + email);
    const passHash = await hashPassword(password);
    const userId = newId("u");

    try {
      db.transaction(() => {
        db.prepare("INSERT INTO users (id, email_hash, pass_hash, created_at) VALUES (?, ?, ?, ?)").run(userId, emailHash, passHash, Date.now());
        // Keep the visitor's current anonymous identity (their posts and votes) and attach the account to it
        const actor = db.prepare("SELECT user_id FROM actors WHERE id = ?").get(req.sess.actorId);
        if (actor && actor.user_id) throw new HttpError(409, "already_signed_in", "You're already signed in.");
        db.prepare("UPDATE actors SET user_id = ? WHERE id = ?").run(userId, req.sess.actorId);
      })();
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err && String(err.code).startsWith("SQLITE_CONSTRAINT")) throw new HttpError(409, "conflict", "We couldn't create that account.");
      throw err;
    }
    startSession(req, res, db.prepare("SELECT id FROM actors WHERE user_id = ?").get(userId).id);
    res.status(204).end();
  });

  router.post("/auth/login", limiters.auth, requireSession, async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const emailHash = hmac("email:" + email);
    if (locked(emailHash)) throw new HttpError(429, "locked", "Too many attempts. Try again in a few minutes.");

    const user = db.prepare("SELECT id, pass_hash FROM users WHERE email_hash = ?").get(emailHash);
    const okPassword = await verifyPassword(password, user ? user.pass_hash : await dummy());
    if (!user || !okPassword) {
      fail(emailHash);
      throw new HttpError(401, "invalid_credentials", "Wrong email or password.");
    }
    failures.delete(emailHash);
    const actor = db.prepare("SELECT id FROM actors WHERE user_id = ?").get(user.id);
    if (!actor) throw new HttpError(401, "invalid_credentials", "Wrong email or password.");
    startSession(req, res, actor.id);
    res.status(204).end();
  });

  router.post("/auth/logout", requireSession, (req, res) => {
    destroySession(db, req);
    res.append("Set-Cookie", `${config.cookieSecure ? "__Host-ug_sid" : "ug_sid"}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? "; Secure" : ""}`);
    res.status(204).end();
  });

  return router;
};
