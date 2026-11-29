"use strict";

/* Raise a concern: issues with facilities, academics or conduct. */
(() => {
  UG.core.startFeedPage({
    key: "concerns",
    view: "concerns",
    title: "Campus concerns.",
    note: "Describe the problem, where it is and since when. Don't name individuals.",
    sort: true,
    compose: {
      placeholder: "Raise a concern...",
      heading: "Raise a concern",
      note: "Be specific and factual. Name the place or facility, not a person.",
      titlePlaceholder: "What is the problem?",
      bodyPlaceholder: "Where is it, since when, and what should change?"
    },
    empty: { title: "No concerns raised.", text: "Raise an issue so it can be discussed." }
  });
})();
