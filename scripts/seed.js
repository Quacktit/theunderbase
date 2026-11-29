"use strict";

// Adds the sample posts and comments (development / first launch). Safe to run once.
const config = require("../src/config");
const { open, newId } = require("../src/db");

const db = open(config.dbFile);
if (db.prepare("SELECT COUNT(*) AS n FROM posts").get().n > 0) {
  console.log("Database already has posts. Nothing seeded.");
  process.exit(0);
}

const H = 3600000, now = Date.now();
const SAMPLE = [
  ["Why is the examination schedule announced so late?", "Does anyone else think we need a proper examination calendar? Students need enough time to plan their preparation.", "Academics", "Neon_Scholar", 2, 48, [["We definitely need a proper schedule.", 12], ["Our department should publish it earlier.", 7]]],
  ["Sometimes university feels lonelier than living alone.", "You can be surrounded by hundreds of people and still feel disconnected. Does anyone else experience this?", "Confession", "Midnight_Owl", 4, 126, [["I understand this feeling.", 31], ["You're definitely not alone.", 24]]],
  ["How do you prepare for first-year BDS practicals?", "Dental anatomy carving, histology slides and dissection all at once. Looking for study tips from senior students.", "Academics", "Void_Coder", 6, 32, [["Practice carving a little every day.", 9], ["Make short notes for histology slides.", 5]]],
  ["The hostel Wi-Fi needs serious improvement.", "Connection drops frequently, especially during the evening. Can we organize a constructive discussion about this?", "Campus Concern", "Silent_Orbit", 8, 67, [["Same problem in our block.", 14], ["We should document the issue.", 6]]],
  ["Annual college fest: volunteers needed?", "Planning meetings start next week. Anyone interested in helping with decorations, registration or sound?", "Events", "Fest_Crew", 10, 41, [["I can help with registration.", 8], ["Count me in for decorations.", 4]]],
  ["The second-floor water cooler has been broken for weeks.", "It has been out of order since the start of the month. Is there a proper way to get this reported and fixed?", "Campus Concern", "Quiet_Lantern", 20, 58, [["Report it to the hostel office in writing.", 11], ["Let's raise it together with a date.", 6]]],
  ["I pretend to understand every lecture so nobody thinks I'm slow.", "Half the time I copy notes without following. Everyone else seems to get it instantly. Does anyone else fake it?", "Confession", "Paper_Ghost", 26, 89, [["Most of us do this at some point.", 22], ["Study groups helped me a lot.", 15]]],
  ["Tips for your first week in the clinic?", "We start clinical postings soon. What should a first-timer know about instruments, sterilisation protocols and talking to patients?", "Clinical", "Steady_Hands", 29, 37, [["Learn the instrument tray setup first.", 10], ["Be calm and explain every step.", 8]]],
  ["CME workshop on endodontics next month", "Registrations open soon. Would anyone be interested in attending together?", "Events", "Campus_Radar", 52, 24, [["Yes, interested!", 5], ["Please share the date once it's confirmed.", 3]]]
];

db.transaction(() => {
  for (const [title, body, category, handle, hrs, score, comments] of SAMPLE) {
    const actorId = newId("a");
    db.prepare("INSERT INTO actors (id, user_id, handle, created_at) VALUES (?, NULL, ?, ?)").run(actorId, handle, now);
    const postId = newId("p");
    db.prepare("INSERT INTO posts (id, actor_id, title, body, category, created_at, score, comment_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(postId, actorId, title, body, category, now - hrs * H, score, comments.length);
    comments.forEach(([text, votes], i) => {
      db.prepare("INSERT INTO comments (id, post_id, actor_id, text, created_at, score) VALUES (?, ?, ?, ?, ?, ?)")
        .run(newId("c"), postId, actorId, text, now - hrs * H + (i + 1) * 60000, votes);
    });
  }
})();
console.log(`Seeded ${SAMPLE.length} sample posts.`);
