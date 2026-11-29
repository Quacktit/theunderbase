"use strict";

// Run with: npm test
const os = require("os");
const path = require("path");
const fs = require("fs");
const test = require("node:test");
const assert = require("node:assert/strict");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ug-test-"));
process.env.NODE_ENV = "test";
process.env.DB_FILE = path.join(tmp, "test.db");
process.env.APP_ORIGIN = "http://localhost:3999";
process.env.PUBLIC_DIR = path.join(__dirname, "..", "public");

const { open } = require("../src/db");
const config = require("../src/config");
const { createApp } = require("../src/app");

const db = open(config.dbFile);
const app = createApp(db);
let server, base;

test.before(async () => {
  await new Promise(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// A tiny browser: keeps the cookie and the CSRF token
function client() {
  let cookie = "", token = "";
  async function call(method, url, body, opts = {}) {
    const headers = { Accept: "application/json" };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && token && !opts.noCsrf) headers["X-CSRF-Token"] = token;
    if (opts.origin) headers.Origin = opts.origin;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of set) { const pair = c.split(";")[0]; if (!pair.endsWith("=")) cookie = pair; else cookie = ""; }
    let data = null;
    if ((res.headers.get("content-type") || "").includes("json")) data = await res.json();
    return { status: res.status, data, headers: res.headers, setCookie: set };
  }
  return {
    call,
    async start() { const r = await call("GET", "/api/csrf"); token = r.data.token; return r; },
    get cookie() { return cookie; }
  };
}

test("security headers are set", async () => {
  const c = client();
  const r = await c.call("GET", "/api/posts");
  const csp = r.headers.get("content-security-policy");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-powered-by"), null);
});

test("session cookie is HttpOnly and SameSite", async () => {
  const c = client();
  const r = await c.start();
  assert.match(r.setCookie[0], /HttpOnly/);
  assert.match(r.setCookie[0], /SameSite=Lax/);
});

test("writes without a CSRF token are rejected", async () => {
  const c = client();
  await c.start();
  const r = await c.call("POST", "/api/posts", { title: "Exam help", body: "Anatomy exam notes please" }, { noCsrf: true });
  assert.equal(r.status, 403);
  const nosession = await client().call("POST", "/api/posts", { title: "x", body: "y" });
  assert.equal(nosession.status, 403);
});

test("cross-site Origin is rejected", async () => {
  const c = client();
  await c.start();
  const r = await c.call("POST", "/api/posts", { title: "Exam help", body: "Anatomy exam notes please" }, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

test("create post, auto category, validation and privacy rules", async () => {
  const c = client();
  await c.start();
  const ok = await c.call("POST", "/api/posts", { title: "Anatomy exam notes", body: "Does anyone have good notes for the practical exam?" });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.post.category, "Academics");
  assert.equal(ok.data.post.mine, true);
  assert.match(ok.data.post.author, /^[A-Za-z]+_[A-Za-z]+_\d\d$/);

  const again = await c.call("POST", "/api/posts", { title: "Second post", body: "Too fast after the first one" });
  assert.equal(again.status, 429);

  const c2 = client(); await c2.start();
  assert.equal((await c2.call("POST", "/api/posts", { title: "Hi", body: "Call me on 9876543210" })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "Hi", body: "mail me at a@b.com" })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "Hi", body: "visit www.spam.com now" })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "Hi", body: "ok", extra: 1 })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "   ", body: "ok" })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "Hi", body: "x".repeat(6000) })).status, 400);
  assert.equal((await c2.call("POST", "/api/posts", { title: "t".repeat(141), body: "ok" })).status, 400);
});

test("HTML in posts is stored as text and returned as JSON", async () => {
  const c = client(); await c.start();
  const r = await c.call("POST", "/api/posts", { title: "<img src=x onerror=alert(1)> hostel", body: "<script>alert(1)</script> the hostel mess" });
  assert.equal(r.status, 201);
  assert.equal(r.data.post.title, "<img src=x onerror=alert(1)> hostel");   // escaped by the frontend when rendering
});

test("voting: one vote per person, client cannot choose the score", async () => {
  const author = client(); await author.start();
  const p = (await author.call("POST", "/api/posts", { title: "Fest volunteers needed", body: "Help with the college fest decorations" })).data.post;
  const a = client(); await a.start();
  const b = client(); await b.start();
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: 1 })).data.votes, 1);
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: 1 })).data.votes, 1);   // same vote twice = still 1
  assert.equal((await b.call("POST", `/api/posts/${p.id}/vote`, { value: 1 })).data.votes, 2);
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: -1 })).data.votes, 0);
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: 0 })).data.votes, 1);
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: 5 })).status, 400);
  assert.equal((await a.call("POST", `/api/posts/${p.id}/vote`, { value: 1, votes: 999 })).status, 400);
  assert.equal((await a.call("POST", "/api/posts/nope_nope/vote", { value: 1 })).status, 404);
  assert.equal((await a.call("POST", "/api/posts/..%2F..%2Fx/vote", { value: 1 })).status, 400);
  const list = await a.call("GET", "/api/posts?view=events");
  assert.ok(list.data.posts.find(x => x.id === p.id));
});

test("save, saved view, mine view, search, sort, paging", async () => {
  const c = client(); await c.start();
  const posts = (await c.call("GET", "/api/posts?view=events")).data.posts;
  const id = posts[0].id;
  assert.equal((await c.call("PUT", `/api/posts/${id}/save`, { saved: true })).data.saved, true);
  const saved = await c.call("GET", "/api/posts?view=saved");
  assert.equal(saved.data.posts.length, 1);
  assert.equal(saved.data.posts[0].saved, true);
  await c.call("PUT", `/api/posts/${id}/save`, { saved: false });
  assert.equal((await c.call("GET", "/api/posts?view=saved")).data.posts.length, 0);
  assert.equal((await client().call("GET", "/api/posts?view=saved")).data.posts.length, 0);

  const found = await c.call("GET", "/api/posts?q=" + encodeURIComponent("anatomy"));
  assert.ok(found.data.posts.length >= 1);
  const weird = await c.call("GET", "/api/posts?q=" + encodeURIComponent("100%_' OR 1=1 --"));
  assert.equal(weird.status, 200);
  assert.equal(weird.data.posts.length, 0);
  for (const sort of ["new", "hot", "top"]) assert.equal((await c.call("GET", `/api/posts?sort=${sort}`)).status, 200);
  assert.equal((await c.call("GET", "/api/posts?view=trending")).status, 200);
  assert.equal((await c.call("GET", "/api/posts?cursor=!!!")).status, 400);
  assert.equal((await c.call("GET", "/api/topics")).status, 200);
});

test("comments listing and comment votes", async () => {
  const c = client(); await c.start();
  const post = (await c.call("GET", "/api/posts")).data.posts[0];
  const actor = db.prepare("SELECT actor_id FROM posts WHERE id = ?").get(post.id).actor_id;
  db.prepare("INSERT INTO comments (id, post_id, actor_id, text, created_at) VALUES ('c_test1', ?, ?, 'First comment', ?)").run(post.id, actor, Date.now());
  const list = await c.call("GET", `/api/posts/${post.id}/comments`);
  assert.equal(list.data.comments.length, 1);
  assert.equal((await c.call("POST", "/api/comments/c_test1/vote", { value: 1 })).data.votes, 1);
  assert.equal((await c.call("POST", "/api/comments/c_test1/vote", { value: 1 })).data.votes, 1);
  assert.equal((await c.call("POST", "/api/comments/c_test1/vote", { value: 0 })).data.votes, 0);
  assert.equal((await c.call("GET", "/api/posts/nope_x/comments")).status, 404);
});

test("accounts: register, logout, wrong password, login, delete", async () => {
  const c = client(); await c.start();
  const post = (await c.call("POST", "/api/posts", { title: "My first confession", body: "I feel lonely sometimes at college" })).data.post;
  assert.equal(post.category, "Confession");
  const me0 = (await c.call("GET", "/api/me")).data;
  assert.equal(me0.user, null);
  assert.equal(me0.stats.posts, 1);

  assert.equal((await c.call("POST", "/api/auth/register", { email: "Student@Example.com", password: "short" })).status, 400);
  assert.equal((await c.call("POST", "/api/auth/register", { email: "nope", password: "a-long-enough-pass" })).status, 400);
  const before = c.cookie;
  const reg = await c.call("POST", "/api/auth/register", { email: "Student@Example.com", password: "a-long-enough-pass" });
  assert.equal(reg.status, 204);
  assert.notEqual(c.cookie, before, "session token must change on register");

  const dup = client(); await dup.start();
  assert.equal((await dup.call("POST", "/api/auth/register", { email: "student@example.com", password: "a-long-enough-pass" })).status, 409);

  await c.start();   // the server issued a fresh session and token
  const me1 = (await c.call("GET", "/api/me")).data;
  assert.ok(me1.user && me1.user.handle);
  assert.equal(me1.stats.posts, 1, "guest posts stay with the new account");

  assert.equal((await c.call("POST", "/api/auth/logout", {})).status, 204);
  assert.equal((await c.call("GET", "/api/me")).data.user, null);

  const c2 = client(); await c2.start();
  const bad = await c2.call("POST", "/api/auth/login", { email: "student@example.com", password: "wrong-wrong-wrong" });
  assert.equal(bad.status, 401);
  const none = await c2.call("POST", "/api/auth/login", { email: "ghost@example.com", password: "wrong-wrong-wrong" });
  assert.equal(none.status, 401);
  assert.deepEqual(bad.data, none.data, "same error whether or not the email exists");

  const before2 = c2.cookie;
  assert.equal((await c2.call("POST", "/api/auth/login", { email: "STUDENT@example.com", password: "a-long-enough-pass" })).status, 204);
  assert.notEqual(c2.cookie, before2, "session token must change on login");
  const me2 = (await c2.call("GET", "/api/me")).data;
  assert.ok(me2.user);
  assert.equal(me2.stats.posts, 1);

  const row = db.prepare("SELECT email_hash, pass_hash FROM users").get();
  assert.ok(!row.email_hash.includes("student") && row.pass_hash.startsWith("scrypt$"), "email and password are never stored in plain text");

  await c2.start();
  assert.equal((await c2.call("DELETE", "/api/me")).status, 204);
  const after = await c2.call("GET", "/api/posts?view=mine");
  assert.equal(after.data.posts.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, 0);
  await c2.start();
  assert.equal((await c2.call("POST", "/api/auth/login", { email: "student@example.com", password: "a-long-enough-pass" })).status, 401);
});

test("login is locked after repeated failures", async () => {
  const c = client(); await c.start();
  await c.call("POST", "/api/auth/register", { email: "lock@example.com", password: "a-long-enough-pass" });
  await c.call("POST", "/api/auth/logout", {});
  const d = client(); await d.start();
  let last;
  for (let i = 0; i < 9; i++) last = await d.call("POST", "/api/auth/login", { email: "lock@example.com", password: "nope-nope-nope" });
  assert.equal(last.status, 429);
  const right = await d.call("POST", "/api/auth/login", { email: "lock@example.com", password: "a-long-enough-pass" });
  assert.equal(right.status, 429, "even the right password is refused while locked");
});

test("delete my posts", async () => {
  const c = client(); await c.start();
  await c.call("POST", "/api/posts", { title: "Delete me please", body: "A post that will be removed" });
  assert.equal((await c.call("GET", "/api/posts?view=mine")).data.posts.length, 1);
  assert.equal((await c.call("DELETE", "/api/me/posts")).status, 204);
  assert.equal((await c.call("GET", "/api/posts?view=mine")).data.posts.length, 0);
});

test("static files: frontend is served, private files are not", async () => {
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/js/api.js")).status, 200);
  for (const p of ["/.env", "/../.env", "/%2e%2e/.env", "/src/config.js", "/package.json", "/data/test.db", "/..%2f..%2fetc%2fpasswd"]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
  }
});

test("bad JSON and unknown routes", async () => {
  const c = client(); await c.start();
  const res = await fetch(base + "/api/posts", { method: "POST", headers: { "Content-Type": "application/json", Cookie: c.cookie, "X-CSRF-Token": "x" }, body: "{bad" });
  assert.ok([400, 403].includes(res.status));
  assert.equal((await c.call("GET", "/api/nothing")).status, 404);
});
