"use strict";

/* Events: fests, workshops, CMEs and meetups. */
(() => {
  UG.core.startFeedPage({
    key: "events",
    view: "events",
    title: "Campus events.",
    note: "Fests, workshops, CMEs and meetups.",
    sort: true,
    compose: {
      placeholder: "Share an event...",
      heading: "Share an event",
      note: "Include what it is, when and where.",
      titlePlaceholder: "Event name...",
      bodyPlaceholder: "Date, time, place and who it's for..."
    },
    empty: { title: "No events yet.", text: "Share what's coming up on campus." }
  });
})();
