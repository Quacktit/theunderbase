"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL UNIQUE,      -- HMAC of the email: the plain email is never stored
  pass_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS actors (
  id TEXT PRIMARY KEY,                  -- private id, never sent to the browser
  user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  handle TEXT NOT NULL,                 -- the public anonymous alias
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 of the cookie value
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS posts_created ON posts(hidden, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_category ON posts(category, hidden, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_actor ON posts(actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS post_votes (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (post_id, actor_id)       -- one vote per person per post, enforced by the database
);
CREATE INDEX IF NOT EXISTS post_votes_actor ON post_votes(actor_id);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, hidden);

CREATE TABLE IF NOT EXISTS comment_votes (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (comment_id, actor_id)
);
CREATE INDEX IF NOT EXISTS comment_votes_actor ON comment_votes(actor_id);

CREATE TABLE IF NOT EXISTS saves (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, actor_id)
);
CREATE INDEX IF NOT EXISTS saves_actor ON saves(actor_id);
`;

function open(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.function("ug_pow", { deterministic: true }, (a, b) => Math.pow(a, b));
  db.exec(SCHEMA);
  if (file !== ":memory:") { try { fs.chmodSync(file, 0o600); } catch (_) { /* best effort */ } }
  return db;
}

const newId = prefix => `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;

const ADJECTIVES = ["Quiet", "Silent", "Midnight", "Neon", "Paper", "Steady", "Hidden", "Gentle", "Wandering", "Curious", "Calm", "Bright", "Misty", "Velvet", "Lunar"];
const NOUNS = ["Owl", "Scholar", "Lantern", "Orbit", "Ghost", "Hands", "Fox", "Comet", "Willow", "Echo", "Raven", "Harbor", "Pebble", "Thistle", "Nomad"];
function newHandle() {
  const pick = list => list[crypto.randomInt(list.length)];
  return `${pick(ADJECTIVES)}_${pick(NOUNS)}_${crypto.randomInt(10, 100)}`;
}

function createActor(db, userId) {
  const id = newId("a");
  db.prepare("INSERT INTO actors (id, user_id, handle, created_at) VALUES (?, ?, ?, ?)").run(id, userId || null, newHandle(), Date.now());
  return id;
}

// Removes everything belonging to one actor and fixes the scores of items they voted on.
function deleteActor(db, actorId) {
  db.transaction(() => {
    db.prepare(`UPDATE posts SET score = score - (SELECT value FROM post_votes WHERE post_id = posts.id AND actor_id = ?)
                WHERE id IN (SELECT post_id FROM post_votes WHERE actor_id = ?)`).run(actorId, actorId);
    db.prepare(`UPDATE comments SET score = score - (SELECT value FROM comment_votes WHERE comment_id = comments.id AND actor_id = ?)
                WHERE id IN (SELECT comment_id FROM comment_votes WHERE actor_id = ?)`).run(actorId, actorId);
    db.prepare("DELETE FROM actors WHERE id = ?").run(actorId);   // cascades to posts, votes, saves, sessions
  })();
}

module.exports = { open, newId, createActor, deleteActor };
