"use strict";

/* ------------------------------------------------------------------
   Core: the shared building blocks every page uses.
   Layout shell, post cards, comment modal, voting, saving, composer.
   Each page file (js/pages/*.js) calls UG.core.startFeedPage({...}).
------------------------------------------------------------------ */
(() => {
  const UG = window.UG;
  const CFG = UG.config;
  const api = UG.api;
  const { $, escapeHTML, cleanText, timeAgo, toast } = UG.util;

  const NAV = Object.freeze([
    { key: "home", file: "index.html", label: "Home", icon: "⌂" },
    { key: "trending", file: "trending.html", label: "Trending", icon: "↗" },
    { key: "confessions", file: "confessions.html", label: "Confessions", icon: "◉" },
    { key: "saved", file: "saved.html", label: "Saved", icon: "▱" },
    { key: "events", file: "events.html", label: "Events", icon: "✳" },
    { key: "concerns", file: "concerns.html", label: "Raise a concern", icon: "⚑" },
    { key: "account", file: "account.html", label: "Account", icon: "◐" }
  ]);
  const nav = key => NAV.find(n => n.key === key);

  const PAGE_FOR_CATEGORY = { Confession: "Confessions", Events: "Events", "Campus Concern": "Raise a concern" };

  /* ---------------------------- Shell ---------------------------- */

  function sideLink(key, active) {
    const n = nav(key), on = key === active;
    return `<a class="nav-item${on ? " active" : ""}" href="${n.file}"${on ? ' aria-current="page"' : ""}><span class="nav-icon">${n.icon}</span><span>${n.label}</span></a>`;
  }
  function pillLink(n, active) {
    const on = n.key === active;
    return `<a class="community-chip${on ? " active" : ""}" href="${n.file}"${on ? ' aria-current="page"' : ""}>${n.label}</a>`;
  }
  function tabLink(key, label, icon, active) {
    const on = key === active;
    return `<a class="mobile-tab${on ? " active" : ""}" href="${nav(key).file}"${on ? ' aria-current="page"' : ""}><span>${icon}</span><small>${label}</small></a>`;
  }

  function shellHTML(active, mainHTML) {
    return `
      <header class="topbar">
        <a class="brand" href="index.html" aria-label="The Underground home"><span class="brand-icon">u.</span><span class="brand-word">the <b>underground</b></span></a>
        <label class="search"><span aria-hidden="true">⌕</span><input id="searchInput" type="search" maxlength="${CFG.maxSearch}" autocomplete="off" placeholder="Search discussions" aria-label="Search posts"></label>
        <a class="guest-pill" href="account.html"><span class="online-dot"></span> Guest</a>
      </header>
      <div class="app-layout">
        <aside class="sidebar">
          <p class="section-label">YOUR SPACE</p>
          ${sideLink("home", active)}${sideLink("trending", active)}${sideLink("confessions", active)}${sideLink("saved", active)}
          <p class="section-label campus-label">CAMPUS</p>
          ${sideLink("events", active)}${sideLink("concerns", active)}
          <p class="section-label campus-label">YOU</p>
          ${sideLink("account", active)}
          <a class="sidebar-footer" href="account.html"><div class="guest-avatar">G</div><div><strong>Anonymous Guest</strong><small>Browsing privately</small></div><span class="more-dots">···</span></a>
        </aside>
        <main class="feed">
          <nav class="mobile-pages" aria-label="Pages">${NAV.map(n => pillLink(n, active)).join("")}</nav>
          ${mainHTML}
        </main>
        <aside class="rightbar">
          <div class="right-card pulse-card"><span class="eyebrow">CAMPUS PULSE</span><h3>What's happening?</h3><div class="pulse-line"><span class="pulse-dot"></span> The community is open</div><p>Find your people. Share what's happening. Keep the conversation going.</p></div>
          <div class="right-card"><div class="card-heading"><span class="eyebrow">PEOPLE ARE TALKING</span><span class="tiny-arrow">↗</span></div><div id="talkList"></div></div>
          <div class="right-card safety-card"><span class="eyebrow">A QUICK REMINDER</span><p>Speak freely. Respect privacy. Challenge ideas, not people. Report threats and harassment.</p></div>
          <footer class="site-footer">THE UNDERGROUND © 2026<br>Built for students, by students.</footer>
        </aside>
      </div>
      <nav class="mobile-nav" aria-label="Mobile navigation">
        ${tabLink("home", "Home", "⌂", active)}${tabLink("trending", "Explore", "↗", active)}
        <button class="mobile-tab create-tab" id="mobileCreate" type="button"><span>＋</span><small>Create</small></button>
        ${tabLink("confessions", "Confess", "◉", active)}${tabLink("account", "Account", "◐", active)}
      </nav>
      <div id="postModal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="modalTitle"><div class="modal-content"><button id="closeModal" class="close-btn" type="button" aria-label="Close">×</button><div id="modalContent"></div></div></div>
      <div id="toast" class="toast" role="status"></div>`;
  }

  function feedMainHTML(o) {
    const sort = o.sort ? `<select id="sortSelect" aria-label="Sort posts"><option value="new">Latest</option><option value="hot">Hot</option><option value="top">Top</option></select>` : "";
    const chips = o.chips ? `
      <section class="community-strip" aria-label="Browse by topic">
        <button class="community-chip active" type="button" data-filter=""><span class="chip-symbol">✳</span> For you</button>
        <button class="community-chip" type="button" data-filter="Confession"><span class="chip-symbol">☾</span> Confessions</button>
        <button class="community-chip" type="button" data-filter="Academics"><span class="chip-symbol">✎</span> Academics</button>
        <button class="community-chip" type="button" data-filter="Clinical"><span class="chip-symbol">＋</span> Clinical</button>
        <button class="community-chip" type="button" data-filter="Campus Life"><span class="chip-symbol">◌</span> Campus life</button>
      </section>` : "";
    const c = o.compose;
    const composer = c ? `
      <section class="composer">
        <div class="guest-avatar">G</div>
        <button id="openComposer" class="composer-trigger" type="button">${escapeHTML(c.placeholder)}</button>
        <button id="quickCreate" class="create-icon" type="button" aria-label="Create post">＋</button>
      </section>
      <div id="composerPanel" class="composer-panel hidden">
        <h3>${escapeHTML(c.heading || "Create a post")}</h3>
        ${c.note ? `<p class="compose-note">${escapeHTML(c.note)}</p>` : ""}
        <input id="postTitle" maxlength="${CFG.maxTitle}" autocomplete="off" placeholder="${escapeHTML(c.titlePlaceholder || "Give your post a title...")}">
        <textarea id="postBody" maxlength="${CFG.maxBody}" placeholder="${escapeHTML(c.bodyPlaceholder || "Share what's on your mind...")}"></textarea>
        <div class="composer-controls"><p class="auto-note">Your post's topic is assigned automatically.</p><button id="publishPost" class="primary-btn" type="button">Post anonymously <span>↗</span></button></div>
        ${api.mode === "demo" ? `<p class="demo-note">Demo mode: posts are stored only in this browser tab. They are not shared with other students.</p>` : ""}
      </div>` : "";

    return `
      <div class="feed-heading"><div><span class="eyebrow">${escapeHTML(o.eyebrow || "THE CAMPUS COMMUNITY")}</span><h1 id="feedTitle">${escapeHTML(o.title)}</h1></div>${sort}</div>
      ${o.note ? `<p class="page-note">${escapeHTML(o.note)}</p>` : ""}
      ${o.top || ""}
      ${chips}${composer}
      <div class="feed-subhead"><span>${escapeHTML(o.subhead || "Recent conversations")}</span><span class="live-label"><i></i> ${escapeHTML(o.liveLabel || "COMMUNITY FEED")}</span></div>
      <section id="posts" class="posts" aria-live="polite" aria-busy="true"></section>
      <div id="emptyState" class="empty hidden"><span>◌</span><h3>${escapeHTML(o.empty.title)}</h3><p>${escapeHTML(o.empty.text)}</p></div>
      <div id="errorState" class="empty hidden"><span>!</span><h3>Couldn't load posts.</h3><p id="errorText"></p><button class="secondary-btn" type="button" data-action="retry">Try again</button></div>
      <div class="load-more-wrap"><button id="loadMore" class="secondary-btn hidden" type="button">Load more</button></div>`;
  }

  /* ---------------------------- Post card ---------------------------- */

  function postCardHTML(post, rank) {
    return `
      <article class="post-card" data-id="${escapeHTML(post.id)}">
        <div class="post-top">
          <div class="post-author">
            <div class="mini-avatar">${escapeHTML(post.author.charAt(0).toUpperCase())}</div>
            <div><strong>${escapeHTML(post.author)}</strong><small>${escapeHTML(timeAgo(post.createdAt))} · Guest identity</small></div>
          </div>
          <span>${rank ? `<span class="rank">#${rank}</span>` : ""}<span class="flair">${escapeHTML(post.category)}</span></span>
        </div>
        <h3>${escapeHTML(post.title)}</h3>
        <p class="post-body">${escapeHTML(post.body)}</p>
        <div class="post-actions">
          <button class="action-btn ${post.myVote === 1 ? "selected" : ""}" type="button" aria-label="Upvote" data-vote="1" data-id="${escapeHTML(post.id)}">↑ ${post.votes}</button>
          <button class="action-btn ${post.myVote === -1 ? "selected" : ""}" type="button" aria-label="Downvote" data-vote="-1" data-id="${escapeHTML(post.id)}">↓</button>
          <button class="action-btn" type="button" data-open="${escapeHTML(post.id)}">◯ ${post.commentCount} Comments</button>
          <span class="action-spacer"></span>
          <button class="action-btn ${post.saved ? "selected" : ""}" type="button" data-save="${escapeHTML(post.id)}">♧ ${post.saved ? "Saved" : "Save"}</button>
        </div>
      </article>`;
  }

  function viewMatches(view, post) {
    switch (view) {
      case "confessions": return post.category === "Confession";
      case "events": return post.category === "Events";
      case "concerns": return post.category === "Campus Concern";
      case "saved": return post.saved;
      default: return true;
    }
  }

  /* ---------------------------- Feed controller ---------------------------- */

  function startFeedPage(o) {
    if (UG.blocked) return null;
    $("shell").innerHTML = shellHTML(o.key, feedMainHTML(o));

    const st = {
      posts: [], cursor: null, category: "", q: "", sort: "new",
      loading: false, error: "", seq: 0, busy: new Set(),
      publishing: false, lastPostAt: 0,
      modal: { postId: null, comments: [], loading: false }
    };
    let lastFocus = null;
    let searchTimer;

    const fail = err => toast(api.errorMessage(err));
    const find = id => st.posts.find(p => p.id === id);

    /* ---- list ---- */
    function render() {
      const empty = !st.loading && !st.error && st.posts.length === 0;
      $("posts").innerHTML = st.loading && st.posts.length === 0
        ? `<div class="empty"><p>Loading…</p></div>`
        : st.posts.map((p, i) => postCardHTML(p, o.rank ? i + 1 : 0)).join("");
      $("posts").setAttribute("aria-busy", String(st.loading));
      $("emptyState").classList.toggle("hidden", !empty);
      $("errorState").classList.toggle("hidden", !st.error);
      $("errorText").textContent = st.error;
      $("loadMore").classList.toggle("hidden", !st.cursor || st.loading);
    }

    async function load(append) {
      const seq = ++st.seq;
      st.loading = true;
      st.error = "";
      if (!append) { st.posts = []; st.cursor = null; }
      render();
      try {
        const r = await api.listPosts({ view: o.view, category: st.category, q: st.q, sort: o.sort ? st.sort : "new", cursor: append ? st.cursor : null });
        if (seq !== st.seq) return;             // a newer request replaced this one
        st.posts = append ? st.posts.concat(r.posts) : r.posts;
        st.cursor = r.nextCursor;
      } catch (err) {
        if (seq !== st.seq) return;
        st.error = api.errorMessage(err);
      }
      st.loading = false;
      render();
    }

    async function loadTopics() {
      try {
        const topics = await api.topics();
        $("talkList").innerHTML = topics.map(t => `
          <div class="trend-item"><small>${escapeHTML(t.category.toUpperCase())}</small><strong>${escapeHTML(t.title.length > 48 ? t.title.slice(0, 47) + "…" : t.title)}</strong><span>${t.count} discussion${t.count === 1 ? "" : "s"}</span></div>`).join("");
      } catch (_) { $("talkList").innerHTML = ""; }
    }

    /* ---- actions ---- */
    async function vote(id, direction) {
      const post = find(id);
      if (!post || st.busy.has(id)) return;
      st.busy.add(id);
      try {
        const r = await api.votePost(id, post.myVote === direction ? 0 : direction);
        post.votes = r.votes;
        post.myVote = r.myVote;
        render();
      } catch (err) { fail(err); } finally { st.busy.delete(id); }
    }

    async function save(id) {
      const post = find(id);
      if (!post || st.busy.has("s" + id)) return;
      st.busy.add("s" + id);
      try {
        const r = await api.savePost(id, !post.saved);
        post.saved = r.saved;
        if (!viewMatches(o.view, post)) st.posts = st.posts.filter(p => p.id !== id);   // e.g. unsave on the Saved page
        render();
        toast(r.saved ? "Added to saved posts." : "Removed from saved posts.");
      } catch (err) { fail(err); } finally { st.busy.delete("s" + id); }
    }

    /* ---- composer ---- */
    function toggleComposer() {
      const panel = $("composerPanel");
      if (!panel) { window.location.href = "index.html#compose"; return; }
      panel.classList.toggle("hidden");
      if (!panel.classList.contains("hidden")) {
        $("postTitle").focus();
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }

    async function publish() {
      if (st.publishing) return;
      const title = cleanText($("postTitle").value, CFG.maxTitle);
      const body = cleanText($("postBody").value, CFG.maxBody);
      if (!title || !body) { toast("Please enter a title and post content."); return; }
      const wait = CFG.postCooldownMs - (Date.now() - st.lastPostAt);
      if (wait > 0) { toast(`Please wait ${Math.ceil(wait / 1000)}s before posting again.`); return; }

      st.publishing = true;
      $("publishPost").disabled = true;
      try {
        const post = await api.createPost({ title, body });
        st.lastPostAt = Date.now();
        $("postTitle").value = "";
        $("postBody").value = "";
        $("composerPanel").classList.add("hidden");
        const fits = viewMatches(o.view, post) && (!st.category || st.category === post.category) && !st.q;
        if (fits) {
          st.posts.unshift(post);
          render();
          toast(`Posted under "${post.category}".`);
        } else {
          toast(`Posted under "${post.category}". Find it on the ${PAGE_FOR_CATEGORY[post.category] || "Home"} page.`);
        }
        loadTopics();
      } catch (err) { fail(err); } finally {
        st.publishing = false;
        $("publishPost").disabled = false;
      }
    }

    /* ---- modal ---- */
    function renderModal() {
      const post = find(st.modal.postId);
      if (!post) return;
      const comments = [...st.modal.comments].sort((a, b) => b.votes - a.votes);
      $("modalContent").innerHTML = `
        <span class="eyebrow">${escapeHTML(post.category)}</span>
        <h2 id="modalTitle">${escapeHTML(post.title)}</h2>
        <p class="post-body">${escapeHTML(post.body)}</p>
        <p class="demo-note">Posted by ${escapeHTML(post.author)} · ${escapeHTML(timeAgo(post.createdAt))}</p>
        <hr>
        <h3>Comments (${st.modal.loading ? "…" : comments.length})</h3>
        ${st.modal.loading ? `<p class="demo-note">Loading comments…</p>` : comments.map(c => `
          <div class="modal-comment">
            <div class="comment-text">${escapeHTML(c.text)}</div>
            <div class="comment-votes">
              <button class="comment-vote-btn ${c.myVote === 1 ? "selected" : ""}" type="button" aria-label="Upvote comment" data-cvote="1" data-comment="${escapeHTML(c.id)}">↑</button>
              <span class="comment-score">${c.votes}</span>
              <button class="comment-vote-btn ${c.myVote === -1 ? "selected" : ""}" type="button" aria-label="Downvote comment" data-cvote="-1" data-comment="${escapeHTML(c.id)}">↓</button>
            </div>
          </div>`).join("")}
        <p class="demo-note">Comment creation will be connected in a later stage.</p>`;
    }

    async function openPost(id) {
      const post = find(id);
      if (!post) return;
      lastFocus = document.activeElement;
      st.modal = { postId: id, comments: [], loading: true };
      renderModal();
      $("postModal").classList.remove("hidden");
      $("closeModal").focus();
      try {
        const comments = await api.listComments(id);
        if (st.modal.postId !== id) return;
        st.modal.comments = comments;
        post.commentCount = comments.length;
      } catch (err) { fail(err); }
      if (st.modal.postId !== id) return;
      st.modal.loading = false;
      renderModal();
      render();
    }

    function closeModal() {
      $("postModal").classList.add("hidden");
      st.modal = { postId: null, comments: [], loading: false };
      if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
      lastFocus = null;
    }

    async function voteComment(commentId, direction) {
      const c = st.modal.comments.find(x => x.id === commentId);
      if (!c || st.busy.has("c" + commentId)) return;
      st.busy.add("c" + commentId);
      try {
        const r = await api.voteComment(commentId, c.myVote === direction ? 0 : direction);
        c.votes = r.votes;
        c.myVote = r.myVote;
        renderModal();
      } catch (err) { fail(err); } finally { st.busy.delete("c" + commentId); }
    }

    /* ---- events ---- */
    document.addEventListener("click", event => {
      const t = event.target;
      if (!(t instanceof Element)) return;

      const cv = t.closest("[data-cvote]");
      if (cv) { voteComment(cv.dataset.comment, Number.parseInt(cv.dataset.cvote, 10)); return; }
      const v = t.closest("[data-vote]");
      if (v) { vote(v.dataset.id, Number.parseInt(v.dataset.vote, 10)); return; }
      const s = t.closest("[data-save]");
      if (s) { save(s.dataset.save); return; }
      const op = t.closest("[data-open]");
      if (op) { openPost(op.dataset.open); return; }
      const f = t.closest("[data-filter]");
      if (f) {
        st.category = CFG.categories.includes(f.dataset.filter) ? f.dataset.filter : "";
        document.querySelectorAll("[data-filter]").forEach(b => b.classList.toggle("active", b === f));
        load(false);
        return;
      }
      if (t.closest('[data-action="retry"]')) load(false);
    });

    const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };
    on("openComposer", "click", toggleComposer);
    on("quickCreate", "click", toggleComposer);
    on("mobileCreate", "click", toggleComposer);
    on("publishPost", "click", publish);
    on("loadMore", "click", () => { if (st.cursor && !st.loading) load(true); });
    on("sortSelect", "change", e => { st.sort = ["new", "hot", "top"].includes(e.target.value) ? e.target.value : "new"; load(false); });
    on("closeModal", "click", closeModal);
    on("postModal", "click", e => { if (e.target === $("postModal")) closeModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && st.modal.postId !== null) closeModal(); });

    on("searchInput", "input", e => {
      if (o.searchRedirect) return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { st.q = cleanText(e.target.value, CFG.maxSearch); load(false); }, 300);
    });
    on("searchInput", "keydown", e => {
      if (!o.searchRedirect || e.key !== "Enter") return;
      const q = cleanText(e.target.value, CFG.maxSearch);
      if (q) window.location.href = `index.html?q=${encodeURIComponent(q)}`;
    });

    /* ---- start ---- */
    if (!o.searchRedirect) {
      const q = cleanText(new URLSearchParams(window.location.search).get("q") || "", CFG.maxSearch);
      if (q) { $("searchInput").value = q; st.q = q; }
    }
    load(false);
    loadTopics();
    if (window.location.hash === "#compose" && $("composerPanel")) toggleComposer();

    return {
      reload: () => load(false),
      reloadTopics: loadTopics,
      isLoading: () => st.loading,
      isModalOpen: () => st.modal.postId !== null
    };
  }

  UG.core = Object.freeze({ NAV, startFeedPage });
})();
