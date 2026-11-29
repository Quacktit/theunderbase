"use strict";

/* Home: the full feed, topic chips, sorting and the composer. */
(() => {
  UG.core.startFeedPage({
    key: "home",
    view: "home",
    title: "Your campus, unfiltered.",
    chips: true,
    sort: true,
    compose: { placeholder: "Start a conversation..." },
    empty: { title: "Nothing here yet.", text: "Start a conversation on campus." }
  });
})();
