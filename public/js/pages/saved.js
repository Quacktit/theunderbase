"use strict";

/* Saved: posts you bookmarked. Unsaving removes the card straight away
   (the core does that because a post no longer matches the "saved" view). */
(() => {
  UG.core.startFeedPage({
    key: "saved",
    view: "saved",
    title: "Your saved discussions.",
    note: UG.api.mode === "demo"
      ? "Saved posts are kept for this browser tab only (demo mode)."
      : "Saved posts are private to you.",
    sort: true,
    subhead: "Saved conversations",
    liveLabel: "YOUR LIST",
    empty: { title: "Nothing saved.", text: "Tap Save on a post to keep it here." }
  });
})();
