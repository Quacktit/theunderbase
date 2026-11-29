"use strict";

/* Confessions: only posts the server/AI files under "Confession". */
(() => {
  UG.core.startFeedPage({
    key: "confessions",
    view: "confessions",
    title: "Whispers from campus.",
    note: "Say what you can't say out loud. Stay kind: no names and no patient details.",
    sort: true,
    compose: {
      placeholder: "Confess something...",
      heading: "Share a confession",
      note: "Don't include names, phone numbers or anything that could identify someone.",
      titlePlaceholder: "Give your confession a title...",
      bodyPlaceholder: "What's on your mind?"
    },
    empty: { title: "No confessions yet.", text: "Be the first to share something." }
  });
})();
