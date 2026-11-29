"use strict";

/* Trending: ranked list, no sort menu (the server decides the ranking),
   and a quiet auto-refresh while the tab is visible. */
(() => {
  const REFRESH_MS = 60000;

  const page = UG.core.startFeedPage({
    key: "trending",
    view: "trending",
    title: "Trending discussions.",
    note: "The most active discussions on campus right now.",
    subhead: "Most active right now",
    rank: true,
    empty: { title: "Nothing is trending yet.", text: "Upvote and comment to push discussions up." }
  });

  if (page) {
    setInterval(() => {
      if (document.visibilityState === "visible" && !page.isLoading() && !page.isModalOpen()) page.reload();
    }, REFRESH_MS);
  }
})();
