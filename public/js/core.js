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

  // Topic chips on the home page: [category, symbol, label]. "" means all posts.
  const CHIPS = Object.freeze([
    ["", "✳", "For you"], ["Confession", "☾", "Confessions"], ["Academics", "✎", "Academics"],
    ["Clinical", "＋", "Clinical"], ["Campus Life", "◌", "Campus life"], ["Campus Concern", "⚑", "Concerns"],
    ["Events", "✦", "Events"], ["General", "◇", "General"]
  ]);
  const SORTS = Object.freeze([["new", "Latest"], ["hot", "Hot"], ["top", "Top"]]);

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
          <div class="sidebar-footer">
            <a class="user-link" href="account.html"><div class="guest-avatar" id="footAvatar">G</div><div><strong id="footName">Anonymous Guest</strong><small id="footSub">Browsing privately</small></div></a>
            <button class="more-dots" id="moreBtn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="More options">···</button>
            <div class="user-menu hidden" id="userMenu" role="menu"></div>
          </div>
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

  function feedMainHTML(o, initialCategory) {
    const sort = o.sort ? `
      <div class="dropdown" id="sortDropdown">
        <button id="sortBtn" class="dropdown-btn" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="Sort posts"><span id="sortLabel">Latest</span><span class="caret" aria-hidden="true">▾</span></button>
        <ul id="sortMenu" class="dropdown-menu hidden" role="listbox" aria-label="Sort posts">
          ${SORTS.map(([value, label], i) => `<li role="option" tabindex="-1" data-sort="${value}" aria-selected="${i === 0}">${label}</li>`).join("")}
        </ul>
      </div>` : "";
    const chips = o.chips ? `
      <section class="community-strip" aria-label="Browse by topic">
        ${CHIPS.map(([cat, symbol, label]) => `<button class="community-chip${cat === initialCategory ? " active" : ""}" type="button" data-filter="${escapeHTML(cat)}"><span class="chip-symbol">${symbol}</span> ${label}</button>`).join("")}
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
        <div class="composer-controls">
          <p class="auto-note">Your post's topic is assigned automatically.</p>
          <div class="composer-buttons">
            <button id="discardPost" class="secondary-btn" type="button">Discard</button>
            <button id="publishPost" class="primary-btn" type="button">Post</button>
          </div>
        </div>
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
          <span>${rank ? `<span class="rank">#${rank}</span>` : ""}<button class="flair" type="button" data-flair="${escapeHTML(post.category)}" title="Show ${escapeHTML(post.category)} posts">${escapeHTML(post.category)}</button></span>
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
    const catParam = new URLSearchParams(window.location.search).get("cat") || "";
    const initialCategory = o.chips && CFG.categories.includes(catParam) ? catParam : "";
    $("shell").innerHTML = shellHTML(o.key, feedMainHTML(o, initialCategory));

    const st = {
      posts: [], cursor: null, category: initialCategory, q: "", sort: "new",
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
      if (empty) {
        const h = $("emptyState").querySelector("h3"), p = $("emptyState").querySelector("p");
        if (st.q) { h.textContent = "No results."; p.textContent = "Try different words."; }
        else if (st.category && o.chips) { h.textContent = `No ${st.category} posts yet.`; p.textContent = "Be the first to post about it."; }
        else { h.textContent = o.empty.title; p.textContent = o.empty.text; }
      }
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

    /* ---- categories ---- */
    function applyCategory(cat) {
      st.category = CFG.categories.includes(cat) ? cat : "";
      document.querySelectorAll("[data-filter]").forEach(b => b.classList.toggle("active", b.dataset.filter === st.category));
      load(false);
    }

    /* ---- discard draft ---- */
    let discardTimer = null;
    function resetDiscardButton() {
      clearTimeout(discardTimer);
      discardTimer = null;
      const b = $("discardPost");
      if (b) { b.textContent = "Discard"; b.classList.remove("confirm"); }
    }
    function discardDraft() {
      const hasText = $("postTitle").value.trim() || $("postBody").value.trim();
      if (hasText && !discardTimer) {                         // first tap: ask to confirm
        const b = $("discardPost");
        b.textContent = "Discard?";
        b.classList.add("confirm");
        discardTimer = setTimeout(resetDiscardButton, 4000);
        return;
      }
      resetDiscardButton();
      $("postTitle").value = "";
      $("postBody").value = "";
      $("composerPanel").classList.add("hidden");
      if (hasText) toast("Draft discarded.");
    }

    /* ---- sort dropdown (custom, matches the theme) ---- */
    function sortOpen() { return !!$("sortMenu") && !$("sortMenu").classList.contains("hidden"); }
    function closeSortMenu(focusButton) {
      if (!$("sortMenu")) return;
      $("sortMenu").classList.add("hidden");
      $("sortBtn").setAttribute("aria-expanded", "false");
      if (focusButton) $("sortBtn").focus();
    }
    function openSortMenu() {
      $("sortMenu").classList.remove("hidden");
      $("sortBtn").setAttribute("aria-expanded", "true");
      const selected = $("sortMenu").querySelector('[aria-selected="true"]') || $("sortMenu").querySelector("li");
      selected.focus();
    }
    function chooseSort(value) {
      const item = SORTS.find(s => s[0] === value);
      if (!item) return;
      st.sort = value;
      $("sortLabel").textContent = item[1];
      $("sortMenu").querySelectorAll("li").forEach(li => li.setAttribute("aria-selected", String(li.dataset.sort === value)));
      closeSortMenu(true);
      load(false);
    }

    /* ---- account menu (the three dots in the left panel) ---- */
    let resetTimer = null;
    function userMenuOpen() { return !$("userMenu").classList.contains("hidden"); }
    function openUserMenu() {
      $("userMenu").classList.remove("hidden");
      $("moreBtn").setAttribute("aria-expanded", "true");
    }
    function closeUserMenu(focusButton) {
      $("userMenu").classList.add("hidden");
      $("moreBtn").setAttribute("aria-expanded", "false");
      clearTimeout(resetTimer);
      resetTimer = null;
      if (focusButton) $("moreBtn").focus();
    }
    function renderUserMenu(signedIn) {
      $("userMenu").innerHTML = `
        <a class="menu-item" role="menuitem" href="account.html"><span class="menu-icon">◐</span>Account &amp; data</a>
        <a class="menu-item" role="menuitem" href="account.html#posts"><span class="menu-icon">▤</span>My posts</a>
        <a class="menu-item" role="menuitem" href="saved.html"><span class="menu-icon">▱</span>Saved posts</a>
        <div class="menu-sep" role="separator"></div>
        <button class="menu-item" role="menuitem" type="button" data-menu="privacy"><span class="menu-icon">◉</span>How anonymity works</button>
        ${signedIn
          ? `<button class="menu-item" role="menuitem" type="button" data-menu="logout"><span class="menu-icon">↩</span>Log out</button>`
          : `<a class="menu-item" role="menuitem" href="account.html"><span class="menu-icon">→</span>Sign in or create account</a>`}
        ${api.mode === "demo" ? `<button class="menu-item danger" role="menuitem" type="button" data-menu="reset"><span class="menu-icon">↺</span>Reset demo data</button>` : ""}`;
    }
    async function loadIdentity() {
      renderUserMenu(false);
      try {
        const me = await api.me();
        const handle = me.user ? me.user.handle : "";
        $("footName").textContent = handle || "Anonymous Guest";
        $("footSub").textContent = me.user ? "Signed in" : "Browsing privately";
        $("footAvatar").textContent = (handle || "G").charAt(0).toUpperCase();
        renderUserMenu(!!me.user);
      } catch (_) { /* keep the guest defaults */ }
    }
    function showInfo() {
      lastFocus = document.activeElement;
      $("modalContent").innerHTML = `
        <span class="eyebrow">YOUR PRIVACY</span>
        <h2 id="modalTitle">How anonymity works</h2>
        <p class="post-body">Your posts and comments are shown under a generated alias, never your name.</p>
        <p class="post-body" style="margin-top:12px">Don't put names, phone numbers or other personal details in a post. Anyone can read it.</p>
        <p class="post-body" style="margin-top:12px">You can delete your posts, or your account, at any time from the Account page.</p>`;
      $("postModal").classList.remove("hidden");
      $("closeModal").focus();
    }
    async function menuAction(kind, button) {
      if (kind === "privacy") { closeUserMenu(false); showInfo(); return; }
      if (kind === "logout") {
        try { await api.logout(); window.location.reload(); } catch (err) { fail(err); }
        return;
      }
      if (kind === "reset") {                                   // demo only, needs a second tap
        if (!resetTimer) {
          const original = button.innerHTML;
          button.innerHTML = `<span class="menu-icon">↺</span>Tap again to confirm`;
          resetTimer = setTimeout(() => { button.innerHTML = original; resetTimer = null; }, 4000);
          return;
        }
        try { await api.deleteAccount(); window.location.reload(); } catch (err) { fail(err); }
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
    const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };
    document.addEventListener("click", event => {
      const t = event.target;
      if (!(t instanceof Element)) return;

      // a click anywhere else closes open menus
      if (sortOpen() && !t.closest("#sortDropdown")) closeSortMenu(false);
      if (userMenuOpen() && !t.closest("#userMenu") && !t.closest("#moreBtn")) closeUserMenu(false);

      const cv = t.closest("[data-cvote]");
      if (cv) { voteComment(cv.dataset.comment, Number.parseInt(cv.dataset.cvote, 10)); return; }
      const v = t.closest("[data-vote]");
      if (v) { vote(v.dataset.id, Number.parseInt(v.dataset.vote, 10)); return; }
      const s = t.closest("[data-save]");
      if (s) { save(s.dataset.save); return; }
      const op = t.closest("[data-open]");
      if (op) { openPost(op.dataset.open); return; }
      const f = t.closest("[data-filter]");
      if (f) { applyCategory(f.dataset.filter); return; }
      const flair = t.closest("[data-flair]");
      if (flair) {
        const cat = flair.dataset.flair;
        if (!CFG.categories.includes(cat)) return;
        if (o.chips) { applyCategory(cat); window.scrollTo({ top: 0, behavior: "smooth" }); }
        else window.location.href = `index.html?cat=${encodeURIComponent(cat)}`;
        return;
      }
      const sortItem = t.closest("[data-sort]");
      if (sortItem) { chooseSort(sortItem.dataset.sort); return; }
      if (t.closest("#sortBtn")) { sortOpen() ? closeSortMenu(false) : openSortMenu(); return; }
      if (t.closest("#moreBtn")) { userMenuOpen() ? closeUserMenu(false) : openUserMenu(); return; }
      const menu = t.closest("[data-menu]");
      if (menu) { menuAction(menu.dataset.menu, menu); return; }
      if (t.closest('[data-action="retry"]')) { load(false); return; }
    });

    // keyboard support for the sort dropdown
    on("sortBtn", "keydown", e => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); sortOpen() ? closeSortMenu(false) : openSortMenu(); }
    });
    on("sortMenu", "keydown", e => {
      const items = [...$("sortMenu").querySelectorAll("li")];
      const i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (i >= 0) chooseSort(items[i].dataset.sort); }
      else if (e.key === "Tab") closeSortMenu(false);
    });

    on("openComposer", "click", toggleComposer);
    on("quickCreate", "click", toggleComposer);
    on("mobileCreate", "click", toggleComposer);
    on("publishPost", "click", publish);
    on("loadMore", "click", () => { if (st.cursor && !st.loading) load(true); });
    on("discardPost", "click", discardDraft);
    on("closeModal", "click", closeModal);
    on("postModal", "click", e => { if (e.target === $("postModal")) closeModal(); });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      if (sortOpen()) { closeSortMenu(true); return; }
      if (userMenuOpen()) { closeUserMenu(true); return; }
      if (!$("postModal").classList.contains("hidden")) closeModal();
    });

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
    loadIdentity();
    if (window.location.hash === "#compose" && $("composerPanel")) toggleComposer();

    return {
      reload: () => load(false),
      reloadTopics: loadTopics,
      isLoading: () => st.loading,
      isModalOpen: () => !$("postModal").classList.contains("hidden")
    };
  }

  UG.core = Object.freeze({ NAV, startFeedPage });
})();
