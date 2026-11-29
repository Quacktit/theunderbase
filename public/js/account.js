"use strict";

/* Account: profile + stats, sign in / create account, session data controls,
   and the list of your own posts. Works in demo mode and with a backend. */
(() => {
  const { $, escapeHTML, cleanText, toast } = UG.util;
  const api = UG.api;
  const DEMO = api.mode === "demo";
  const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

  const page = UG.core.startFeedPage({
    key: "account",
    view: "mine",
    eyebrow: "YOUR SPACE",
    title: "Your account.",
    note: "You're browsing anonymously. Nothing on this page is shown publicly.",
    top: `<div id="accountTop"><div class="auth-card"><p>Loading…</p></div></div>`,
    subhead: "Your posts",
    liveLabel: "YOUR POSTS",
    searchRedirect: true,
    empty: { title: "No posts yet.", text: "Posts you create will appear here." }
  });
  if (!page) return;

  let me = null;
  const confirmTimers = new Map();

  function accountHTML() {
    const signedIn = !!me.user;
    const s = me.stats;

    const profile = `
      <section class="profile-card">
        <div class="guest-avatar">${escapeHTML((signedIn ? me.user.handle : "G").charAt(0).toUpperCase())}</div>
        <div><strong>${escapeHTML(signedIn ? me.user.handle : "Anonymous_Guest")}</strong><small>${signedIn ? "Signed in" : "Guest session · not signed in"}</small></div>
        <div class="stat-grid">
          <div class="stat"><b>${s.posts}</b><span>Your posts</span></div>
          <div class="stat"><b>${s.votes}</b><span>Votes on your posts</span></div>
          <div class="stat"><b>${s.saved}</b><span>Saved posts</span></div>
          <div class="stat"><b>${s.commentVotes}</b><span>Comment votes</span></div>
        </div>
      </section>`;

    const auth = signedIn ? `
      <section class="auth-card">
        <h3>Signed in</h3>
        <p>Your email is used only to sign in. It is never shown on your posts.</p>
        <div class="btn-row"><button class="secondary-btn" type="button" data-act="logout">Log out</button></div>
      </section>` : `
      <section class="auth-card">
        <h3>Sign in or create an account</h3>
        <p>${DEMO ? "Accounts are not connected yet (demo mode). This form only checks your input; nothing is sent or saved."
                  : "Your email is used only to sign in. It is never shown on your posts."}</p>
        <div class="auth-tabs" role="tablist">
          <button class="auth-tab active" type="button" role="tab" data-tab="signin">Sign in</button>
          <button class="auth-tab" type="button" role="tab" data-tab="signup">Create account</button>
        </div>
        <div id="panelSignin">
          <label class="field"><span>Email</span><input id="siEmail" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com"></label>
          <label class="field"><span>Password</span><input id="siPass" type="password" maxlength="128" autocomplete="current-password" placeholder="Your password"></label>
          <button class="primary-btn" type="button" data-act="signin">Sign in</button>
        </div>
        <div id="panelSignup" class="hidden">
          <label class="field"><span>Email</span><input id="suEmail" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com"></label>
          <label class="field"><span>Password (10+ characters)</span><input id="suPass" type="password" maxlength="128" autocomplete="new-password" placeholder="Create a password"></label>
          <label class="field"><span>Confirm password</span><input id="suPass2" type="password" maxlength="128" autocomplete="new-password" placeholder="Repeat the password"></label>
          <label class="check"><input id="suAge" type="checkbox"><span>I am 18 years or older.</span></label>
          <button class="primary-btn" type="button" data-act="signup">Create account</button>
        </div>
      </section>`;

    const data = `
      <section class="auth-card">
        <h3>Your data</h3>
        <p>${DEMO ? "Everything in this demo lives in this browser tab only." : "You can delete your posts or your whole account at any time."}</p>
        <div class="btn-row">
          <button class="secondary-btn" type="button" data-confirm="deleteposts">Delete my posts</button>
          ${DEMO ? `<button class="danger-btn" type="button" data-confirm="reset">Reset all demo data</button>`
                 : signedIn ? `<button class="danger-btn" type="button" data-confirm="deleteaccount">Delete my account</button>` : ""}
        </div>
      </section>`;

    return profile + auth + data;
  }

  async function renderAccount() {
    try { me = await api.me(); } catch (err) {
      $("accountTop").innerHTML = `<div class="auth-card"><p>${escapeHTML(api.errorMessage(err))}</p></div>`;
      return;
    }
    $("accountTop").innerHTML = accountHTML();
  }

  function clearPasswords() {
    ["siPass", "suPass", "suPass2"].forEach(id => { const el = $(id); if (el) el.value = ""; });
  }

  async function doSignin() {
    const email = cleanText($("siEmail").value, 254);
    const pass = $("siPass").value;
    if (!EMAIL_RE.test(email)) return toast("Enter a valid email address.");
    if (!pass) return toast("Enter your password.");
    try {
      await api.login(email, pass);
      clearPasswords();
      window.location.reload();
    } catch (err) { clearPasswords(); toast(api.errorMessage(err)); }
  }

  async function doSignup() {
    const email = cleanText($("suEmail").value, 254);
    const pass = $("suPass").value, pass2 = $("suPass2").value;
    if (!EMAIL_RE.test(email)) return toast("Enter a valid email address.");
    if (pass.length < 10) return toast("Use a password of at least 10 characters.");
    if (pass.toLowerCase() === email.toLowerCase()) return toast("Your password can't be your email.");
    if (pass !== pass2) return toast("The passwords don't match.");
    if (!$("suAge").checked) return toast("You must be 18 or older.");
    try {
      const r = await api.register(email, pass);
      clearPasswords();
      if (r.pendingVerification) toast("Check your email to verify your account.");
      else window.location.reload();
    } catch (err) { clearPasswords(); toast(api.errorMessage(err)); }
  }

  // Destructive buttons need a second tap within 5 seconds.
  async function confirmAction(btn) {
    const kind = btn.dataset.confirm;
    if (!confirmTimers.has(kind)) {
      const original = btn.textContent;
      btn.textContent = "Tap again to confirm";
      confirmTimers.set(kind, setTimeout(() => { btn.textContent = original; confirmTimers.delete(kind); }, 5000));
      return;
    }
    clearTimeout(confirmTimers.get(kind));
    confirmTimers.delete(kind);
    try {
      if (kind === "deleteposts") {
        await api.deleteMyPosts();
        toast("Your posts were deleted.");
        page.reload();
        page.reloadTopics();
        await renderAccount();
      } else {
        await api.deleteAccount();
        window.location.reload();
      }
    } catch (err) { toast(api.errorMessage(err)); await renderAccount(); }
  }

  document.addEventListener("click", async event => {
    const t = event.target;
    if (!(t instanceof Element) || !$("accountTop") || !$("accountTop").contains(t)) return;

    const tab = t.closest("[data-tab]");
    if (tab) {
      const which = tab.dataset.tab === "signup" ? "signup" : "signin";
      document.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("active", b === tab));
      $("panelSignin").classList.toggle("hidden", which !== "signin");
      $("panelSignup").classList.toggle("hidden", which !== "signup");
      return;
    }
    const act = t.closest("[data-act]");
    if (act) {
      if (act.dataset.act === "signin") doSignin();
      else if (act.dataset.act === "signup") doSignup();
      else if (act.dataset.act === "logout") {
        try { await api.logout(); window.location.reload(); } catch (err) { toast(api.errorMessage(err)); }
      }
      return;
    }
    const conf = t.closest("[data-confirm]");
    if (conf) confirmAction(conf);
  });

  renderAccount();
})();
