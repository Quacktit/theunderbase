"use strict";

/* ------------------------------------------------------------------
   API layer. Pages never call fetch() themselves; they call UG.api.*

   Two implementations with the same methods:
     - remote: talks to your backend (see API.md)
     - demo:   runs in this browser tab (sessionStorage), no server needed
   Switch with UG.config.mode in config.js.

   Everything that comes back from the server is treated as untrusted:
   it is re-validated and cleaned here before any page sees it.
------------------------------------------------------------------ */
(() => {
  const UG = window.UG;
  const CFG = UG.config;
  const { cleanText, clampInt, validId } = UG.util;

  const VIEWS = ["home", "trending", "confessions", "saved", "events", "concerns", "mine"];
  const SORTS = ["new", "hot", "top"];

  class ApiError extends Error {
    constructor(status, code, detail) {
      super(code);
      this.status = status;
      this.code = code;
      this.detail = detail || "";
    }
  }

  const MESSAGES = {
    0: "Network problem. Check your connection and try again.",
    401: "Please sign in to do that.",
    403: "That action isn't allowed. Refresh the page and try again.",
    404: "That no longer exists.",
    409: "That conflicts with existing data.",
    413: "That is too large.",
    429: "You're doing that too fast. Please wait a moment.",
    501: "This needs the backend, which isn't connected yet (demo mode).",
    503: "The service is busy. Please try again shortly."
  };

  function errorMessage(err) {
    if (err instanceof ApiError) {
      if ((err.status === 400 || err.status === 422) && err.detail) return err.detail;
      return MESSAGES[err.status] || "Something went wrong. Please try again.";
    }
    return "Something went wrong. Please try again.";
  }

  /* ---------------------------- Validation of server data ---------------------------- */

  function toMs(value) {
    const n = typeof value === "number" ? value : Date.parse(value);
    return Number.isFinite(n) ? n : Date.now();
  }

  function normalizePost(raw) {
    if (!raw || typeof raw !== "object" || !validId(raw.id)) return null;
    const title = cleanText(raw.title, CFG.maxTitle);
    const body = cleanText(raw.body, CFG.maxBody);
    if (!title || !body) return null;
    const vote = raw.myVote === 1 || raw.myVote === -1 ? raw.myVote : 0;
    return {
      id: String(raw.id),
      title, body,
      category: CFG.categories.includes(raw.category) ? raw.category : "General",
      author: cleanText(raw.author, 40) || "Anonymous",
      createdAt: toMs(raw.createdAt),
      votes: clampInt(raw.votes, -1e7, 1e7, 0),
      commentCount: clampInt(raw.commentCount, 0, 1e7, 0),
      myVote: vote,
      saved: raw.saved === true,
      mine: raw.mine === true
    };
  }

  function normalizeComment(raw) {
    if (!raw || typeof raw !== "object" || !validId(raw.id)) return null;
    const text = cleanText(raw.text, 1000);
    if (!text) return null;
    return {
      id: String(raw.id),
      text,
      votes: clampInt(raw.votes, -1e7, 1e7, 0),
      myVote: raw.myVote === 1 || raw.myVote === -1 ? raw.myVote : 0
    };
  }

  function normalizeVoteResult(raw) {
    if (!raw || typeof raw !== "object") throw new ApiError(502, "bad_response");
    return {
      votes: clampInt(raw.votes, -1e7, 1e7, 0),
      myVote: raw.myVote === 1 || raw.myVote === -1 ? raw.myVote : 0
    };
  }

  function normalizeCursor(value) {
    return typeof value === "string" && /^[A-Za-z0-9_=.\-]{1,200}$/.test(value) ? value : null;
  }

  function normalizeMe(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const s = r.stats && typeof r.stats === "object" ? r.stats : {};
    const user = r.user && typeof r.user === "object"
      ? { handle: cleanText(r.user.handle, 40) || "Anonymous" } : null;
    return {
      user,
      stats: {
        posts: clampInt(s.posts, 0, 1e9, 0),
        votes: clampInt(s.votes, -1e9, 1e9, 0),
        saved: clampInt(s.saved, 0, 1e9, 0),
        commentVotes: clampInt(s.commentVotes, 0, 1e9, 0)
      }
    };
  }

  function normalizeTopics(raw) {
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.topics) ? raw.topics : []);
    return list.slice(0, 3).map(t => ({
      category: CFG.categories.includes(t && t.category) ? t.category : "General",
      title: cleanText(t && t.title, 140),
      count: clampInt(t && t.count, 0, 1e9, 0)
    })).filter(t => t.title);
  }

  function checkId(id) {
    if (!validId(id)) throw new ApiError(400, "bad_id");
    return encodeURIComponent(String(id));
  }

  function checkVote(value) {
    if (value !== -1 && value !== 0 && value !== 1) throw new ApiError(400, "bad_vote");
    return value;
  }

  function listQuery(opts) {
    const o = opts || {};
    return {
      view: VIEWS.includes(o.view) ? o.view : "home",
      category: CFG.categories.includes(o.category) ? o.category : "",
      q: cleanText(o.q, CFG.maxSearch),
      sort: SORTS.includes(o.sort) ? o.sort : "new",
      cursor: normalizeCursor(o.cursor)
    };
  }

  /* ====================================================================
     REMOTE (your backend)
  ==================================================================== */
  const remote = (() => {
    let csrf = null;

    async function rawFetch(method, path, body, extraHeaders) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CFG.requestTimeoutMs);
      try {
        const headers = Object.assign({ Accept: "application/json" }, extraHeaders);
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const res = await fetch(CFG.apiBase + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          credentials: "same-origin",     // session cookie (HttpOnly) travels automatically
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: controller.signal
        });
        if (res.status === 204) return { status: 204, data: null };
        const type = res.headers.get("content-type") || "";
        let data = null;
        if (type.includes("application/json")) {
          try { data = await res.json(); } catch (_) { data = null; }
        }
        if (!res.ok) {
          const detail = data && typeof data.message === "string" ? cleanText(data.message, 200) : "";
          const code = data && typeof data.error === "string" ? cleanText(data.error, 60) : "request_failed";
          throw new ApiError(res.status, code, detail);
        }
        if (data === null) throw new ApiError(502, "bad_response");
        return { status: res.status, data };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(0, "network");
      } finally {
        clearTimeout(timer);
      }
    }

    async function getCsrf(force) {
      if (csrf && !force) return csrf;
      const { data } = await rawFetch("GET", "/csrf");
      if (!data || typeof data.token !== "string" || data.token.length > 300) throw new ApiError(502, "bad_response");
      csrf = data.token;
      return csrf;
    }

    // State-changing requests carry a CSRF token. On a 403 we refresh it once and retry.
    async function send(method, path, body) {
      if (method === "GET") return (await rawFetch("GET", path)).data;
      try {
        return (await rawFetch(method, path, body, { "X-CSRF-Token": await getCsrf(false) })).data;
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          return (await rawFetch(method, path, body, { "X-CSRF-Token": await getCsrf(true) })).data;
        }
        throw err;
      }
    }

    return {
      async listPosts(opts) {
        const q = listQuery(opts);
        const p = new URLSearchParams({ view: q.view, sort: q.sort });
        if (q.category) p.set("category", q.category);
        if (q.q) p.set("q", q.q);
        if (q.cursor) p.set("cursor", q.cursor);
        const data = await send("GET", `/posts?${p.toString()}`);
        const posts = (Array.isArray(data.posts) ? data.posts : []).slice(0, 100).map(normalizePost).filter(Boolean);
        return { posts, nextCursor: normalizeCursor(data.nextCursor) };
      },
      async topics() { return normalizeTopics(await send("GET", "/topics")); },
      async createPost(input) {
        const title = cleanText(input && input.title, CFG.maxTitle);
        const body = cleanText(input && input.body, CFG.maxBody);
        if (!title || !body) throw new ApiError(400, "empty", "Please enter a title and post content.");
        const data = await send("POST", "/posts", { title, body });
        const post = normalizePost(data && data.post);
        if (!post) throw new ApiError(502, "bad_response");
        return post;
      },
      async votePost(id, value) {
        return normalizeVoteResult(await send("POST", `/posts/${checkId(id)}/vote`, { value: checkVote(value) }));
      },
      async savePost(id, saved) {
        const data = await send("PUT", `/posts/${checkId(id)}/save`, { saved: saved === true });
        return { saved: !!(data && data.saved === true) };
      },
      async listComments(postId) {
        const data = await send("GET", `/posts/${checkId(postId)}/comments`);
        return (Array.isArray(data.comments) ? data.comments : []).slice(0, 500).map(normalizeComment).filter(Boolean);
      },
      async voteComment(commentId, value) {
        return normalizeVoteResult(await send("POST", `/comments/${checkId(commentId)}/vote`, { value: checkVote(value) }));
      },
      async me() { return normalizeMe(await send("GET", "/me")); },
      async register(email, password) {
        const data = await send("POST", "/auth/register", { email, password });
        csrf = null;
        return { pendingVerification: !!(data && data.pendingVerification === true) };
      },
      async login(email, password) { await send("POST", "/auth/login", { email, password }); csrf = null; return true; },
      async logout() { await send("POST", "/auth/logout", {}); csrf = null; return true; },
      async deleteMyPosts() { await send("DELETE", "/me/posts"); return true; },
      async deleteAccount() { await send("DELETE", "/me"); csrf = null; return true; }
    };
  })();

  /* ====================================================================
     DEMO (no server: sessionStorage inside this tab)
  ==================================================================== */
  const demo = (() => {
    const KEY = "underground_demo_v2";
    let S = null;

    const RULES = [
      ["Campus Concern", /\b(harass|ragging|unsafe|threat|complain|complaint|broken|not working|out of order|wi-?fi|internet|mess food|water supply|water cooler|electricity|fees?|corruption|bribe)\b/i],
      ["Confession", /\b(confess|confession|secret|never told|nobody knows|lonely|loneliness|anxious|anxiety|stressed|crush|regret|ashamed|burnout|homesick|pretend)\b/i],
      ["Clinical", /\b(patient|patients|clinic|clinical|extraction|filling|root canal|rct|scaling|ortho|oral|dental chair|opd|case sheet|posting|postings)\b/i],
      ["Events", /\b(event|events|fest|festival|competition|workshop|seminar|cme|conference|cultural|sports day|farewell|freshers|volunteers)\b/i],
      ["Academics", /\b(exam|exams|syllabus|viva|practical|practicals|anatomy|histology|physiology|notes|lecture|attendance|internal|marks|university|study|studying|prepare|preparation|carving)\b/i],
      ["Campus Life", /\b(hostel|canteen|mess|library|roommate|friends|bus|transport|campus|club|hangout)\b/i]
    ];

    function classify(title, body) {
      const text = `${title} ${body}`;
      for (const [category, regex] of RULES) if (regex.test(text)) return category;
      return "General";
    }

    function seed() {
      const now = Date.now(), H = 3600000;
      const mk = (id, title, body, category, author, hrs, votes, cs) => ({
        id: String(id), title, body, category, author, ts: now - hrs * H, votes, saved: false, mine: false,
        comments: cs.map((c, i) => ({ id: `${id}-${i + 1}`, text: c[0], votes: c[1] }))
      });
      return {
        v: 2, next: 10, created: 0, lastAt: 0, myVotes: {}, cVotes: {},
        posts: [
          mk(1, "Why is the examination schedule announced so late?", "Does anyone else think we need a proper examination calendar? Students need enough time to plan their preparation.", "Academics", "Neon_Scholar", 2, 48, [["We definitely need a proper schedule.", 12], ["Our department should publish it earlier.", 7]]),
          mk(2, "Sometimes university feels lonelier than living alone.", "You can be surrounded by hundreds of people and still feel disconnected. Does anyone else experience this?", "Confession", "Midnight_Owl", 4, 126, [["I understand this feeling.", 31], ["You're definitely not alone.", 24]]),
          mk(3, "How do you prepare for first-year BDS practicals?", "Dental anatomy carving, histology slides and dissection all at once. Looking for study tips from senior students.", "Academics", "Void_Coder", 6, 32, [["Practice carving a little every day.", 9], ["Make short notes for histology slides.", 5]]),
          mk(4, "The hostel Wi-Fi needs serious improvement.", "Connection drops frequently, especially during the evening. Can we organize a constructive discussion about this?", "Campus Concern", "Silent_Orbit", 8, 67, [["Same problem in our block.", 14], ["We should document the issue.", 6]]),
          mk(5, "Annual college fest: volunteers needed?", "Planning meetings start next week. Anyone interested in helping with decorations, registration or sound?", "Events", "Fest_Crew", 10, 41, [["I can help with registration.", 8], ["Count me in for decorations.", 4]]),
          mk(6, "The second-floor water cooler has been broken for weeks.", "It has been out of order since the start of the month. Is there a proper way to get this reported and fixed?", "Campus Concern", "Quiet_Lantern", 20, 58, [["Report it to the hostel office in writing.", 11], ["Let's raise it together with a date.", 6]]),
          mk(7, "I pretend to understand every lecture so nobody thinks I'm slow.", "Half the time I copy notes without following. Everyone else seems to get it instantly. Does anyone else fake it?", "Confession", "Paper_Ghost", 26, 89, [["Most of us do this at some point.", 22], ["Study groups helped me a lot.", 15]]),
          mk(8, "Tips for your first week in the clinic?", "We start clinical postings soon. What should a first-timer know about instruments, sterilisation protocols and talking to patients?", "Clinical", "Steady_Hands", 29, 37, [["Learn the instrument tray setup first.", 10], ["Be calm and explain every step.", 8]]),
          mk(9, "CME workshop on endodontics next month", "Registrations open soon. Would anyone be interested in attending together?", "Events", "Campus_Radar", 52, 24, [["Yes, interested!", 5], ["Please share the date once it's confirmed.", 3]])
        ]
      };
    }

    function cleanVotes(obj, re) {
      const out = {};
      if (obj && typeof obj === "object") {
        for (const [k, v] of Object.entries(obj)) if (re.test(k) && (v === 1 || v === -1)) out[k] = v;
      }
      return out;
    }

    function load() {
      try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw || raw.length > 600000) return null;
        const d = JSON.parse(raw);
        if (!d || d.v !== 2 || !Array.isArray(d.posts) || d.posts.length > 300) return null;
        const posts = d.posts.map(p => {
          if (!p || !validId(p.id)) return null;
          const title = cleanText(p.title, CFG.maxTitle), body = cleanText(p.body, CFG.maxBody);
          if (!title || !body) return null;
          return {
            id: String(p.id), title, body,
            category: CFG.categories.includes(p.category) ? p.category : "General",
            author: cleanText(p.author, 40) || "Anonymous_Guest",
            ts: clampInt(p.ts, 0, 8.64e15, Date.now()),
            votes: clampInt(p.votes, -1e6, 1e6, 0),
            saved: p.saved === true, mine: p.mine === true,
            comments: (Array.isArray(p.comments) ? p.comments.slice(0, 200) : []).map(c => {
              if (!c || !validId(c.id)) return null;
              const text = cleanText(c.text, 1000);
              return text ? { id: String(c.id), text, votes: clampInt(c.votes, -1e6, 1e6, 0) } : null;
            }).filter(Boolean)
          };
        }).filter(Boolean);
        if (!posts.length && d.posts.length) return null;
        return {
          v: 2, posts,
          myVotes: cleanVotes(d.myVotes, /^[A-Za-z0-9_-]{1,64}$/),
          cVotes: cleanVotes(d.cVotes, /^[A-Za-z0-9_-]{1,64}$/),
          next: clampInt(d.next, 1, 1e9, posts.length + 1),
          created: clampInt(d.created, 0, 1000, 0),
          lastAt: clampInt(d.lastAt, 0, 8.64e15, 0)
        };
      } catch (_) { return null; }
    }

    function persist() { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { /* ignore */ } }
    function st() { if (!S) { S = load() || seed(); persist(); } return S; }

    function toPost(p) {
      return {
        id: p.id, title: p.title, body: p.body, category: p.category, author: p.author,
        createdAt: p.ts, votes: p.votes, commentCount: p.comments.length,
        myVote: st().myVotes[p.id] || 0, saved: p.saved, mine: p.mine
      };
    }

    function inView(view, p) {
      switch (view) {
        case "confessions": return p.category === "Confession";
        case "events": return p.category === "Events";
        case "concerns": return p.category === "Campus Concern";
        case "saved": return p.saved;
        case "mine": return p.mine;
        default: return true;
      }
    }

    function findComment(id) {
      for (const p of st().posts) {
        const c = p.comments.find(x => x.id === id);
        if (c) return { post: p, comment: c };
      }
      return null;
    }

    return {
      async listPosts(opts) {
        const q = listQuery(opts);
        let list = st().posts.filter(p => inView(q.view, p));
        if (q.category) list = list.filter(p => p.category === q.category);
        if (q.q) {
          const needle = q.q.toLowerCase();
          list = list.filter(p => `${p.title} ${p.body} ${p.category} ${p.author}`.toLowerCase().includes(needle));
        }
        const now = Date.now();
        const hot = p => (p.votes + p.comments.length * 2 + 1) / Math.pow(Math.max(0, (now - p.ts) / 3600000) + 2, 1.3);
        if (q.view === "trending") list.sort((a, b) => (b.votes + b.comments.length * 2) - (a.votes + a.comments.length * 2));
        else if (q.sort === "hot") list.sort((a, b) => hot(b) - hot(a));
        else if (q.sort === "top") list.sort((a, b) => b.votes - a.votes);
        else list.sort((a, b) => b.ts - a.ts);
        return { posts: list.map(toPost), nextCursor: null };
      },
      async topics() {
        const byCat = new Map();
        for (const p of st().posts) {
          const e = byCat.get(p.category) || { count: 0, top: p };
          e.count++;
          if (p.votes > e.top.votes) e.top = p;
          byCat.set(p.category, e);
        }
        return [...byCat.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 3)
          .map(([category, e]) => ({ category, title: e.top.title, count: e.count }));
      },
      async createPost(input) {
        const s = st();
        const title = cleanText(input && input.title, CFG.maxTitle);
        const body = cleanText(input && input.body, CFG.maxBody);
        if (!title || !body) throw new ApiError(400, "empty", "Please enter a title and post content.");
        if (s.created >= CFG.maxPostsPerSession) throw new ApiError(429, "limit");
        if (Date.now() - s.lastAt < CFG.postCooldownMs) throw new ApiError(429, "cooldown");
        const post = {
          id: String(s.next++), title, body, category: classify(title, body),
          author: "Anonymous_Guest", ts: Date.now(), votes: 0, saved: false, mine: true, comments: []
        };
        s.posts.unshift(post);
        s.created++;
        s.lastAt = Date.now();
        persist();
        return toPost(post);
      },
      async votePost(id, value) {
        checkVote(value);
        const s = st();
        const p = s.posts.find(x => x.id === String(id));
        if (!p) throw new ApiError(404, "not_found");
        const old = s.myVotes[p.id] || 0;
        p.votes += value - old;
        if (value === 0) delete s.myVotes[p.id]; else s.myVotes[p.id] = value;
        persist();
        return { votes: p.votes, myVote: value };
      },
      async savePost(id, saved) {
        const p = st().posts.find(x => x.id === String(id));
        if (!p) throw new ApiError(404, "not_found");
        p.saved = saved === true;
        persist();
        return { saved: p.saved };
      },
      async listComments(postId) {
        const s = st();
        const p = s.posts.find(x => x.id === String(postId));
        if (!p) throw new ApiError(404, "not_found");
        return p.comments.map(c => ({ id: c.id, text: c.text, votes: c.votes, myVote: s.cVotes[c.id] || 0 }));
      },
      async voteComment(commentId, value) {
        checkVote(value);
        const s = st();
        const found = findComment(String(commentId));
        if (!found) throw new ApiError(404, "not_found");
        const old = s.cVotes[found.comment.id] || 0;
        found.comment.votes += value - old;
        if (value === 0) delete s.cVotes[found.comment.id]; else s.cVotes[found.comment.id] = value;
        persist();
        return { votes: found.comment.votes, myVote: value };
      },
      async me() {
        const s = st();
        const mine = s.posts.filter(p => p.mine);
        return {
          user: null,
          stats: {
            posts: mine.length,
            votes: mine.reduce((sum, p) => sum + p.votes, 0),
            saved: s.posts.filter(p => p.saved).length,
            commentVotes: Object.keys(s.cVotes).length
          }
        };
      },
      async register() { throw new ApiError(501, "not_connected"); },
      async login() { throw new ApiError(501, "not_connected"); },
      async logout() { return true; },
      async deleteMyPosts() { const s = st(); s.posts = s.posts.filter(p => !p.mine); persist(); return true; },
      async deleteAccount() { try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ } S = null; return true; }
    };
  })();

  const impl = CFG.mode === "api" ? remote : demo;
  UG.api = Object.freeze(Object.assign({ mode: CFG.mode === "api" ? "api" : "demo", ApiError, errorMessage }, impl));
})();
