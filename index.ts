import Database from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const dbPath = process.env.DATABASE_URL || "./data/app.db";
mkdirSync(dirname(dbPath), { recursive: true });
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

const publicDir = `${import.meta.dir}/public`;

// --- helpers ---------------------------------------------------------------

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Aggregate stats used by the dashboard.
function getStats() {
  const total = (db.query("SELECT COUNT(*) AS n FROM logs").get() as { n: number }).n;

  // Count for the current local day. SQLite's localtime keeps this in the
  // server's timezone, which is good enough for a personal tracker.
  const today = (
    db
      .query("SELECT COUNT(*) AS n FROM logs WHERE date(ts) = date('now', 'localtime')")
      .get() as { n: number }
  ).n;

  // Last 7 days including today, oldest first — for the mini bar chart.
  const week = db
    .query(
      `SELECT date(d.day) AS day,
              (SELECT COUNT(*) FROM logs WHERE date(logs.ts, 'localtime') = date(d.day)) AS n
       FROM (
         SELECT date('now', 'localtime', '-6 days') AS day
         UNION ALL SELECT date('now', 'localtime', '-5 days')
         UNION ALL SELECT date('now', 'localtime', '-4 days')
         UNION ALL SELECT date('now', 'localtime', '-3 days')
         UNION ALL SELECT date('now', 'localtime', '-2 days')
         UNION ALL SELECT date('now', 'localtime', '-1 days')
         UNION ALL SELECT date('now', 'localtime')
       ) d`,
    )
    .all() as { day: string; n: number }[];

  const recent = db
    .query("SELECT id, ts FROM logs ORDER BY id DESC LIMIT 10")
    .all() as { id: number; ts: string }[];

  return { total, today, week, recent };
}

// --- routes ----------------------------------------------------------------

export default {
  port: process.env.PORT || 3000,
  fetch(req: Request) {
    const { pathname } = new URL(req.url);

    if (pathname === "/api/stats" && req.method === "GET") {
      return json(getStats());
    }

    if (pathname === "/api/log" && req.method === "POST") {
      db.run("INSERT INTO logs DEFAULT VALUES");
      return json(getStats(), 201);
    }

    // Undo the most recently logged can.
    if (pathname === "/api/log" && req.method === "DELETE") {
      db.run("DELETE FROM logs WHERE id = (SELECT MAX(id) FROM logs)");
      return json(getStats());
    }

    // Static files.
    const filePath = `${publicDir}${pathname === "/" ? "/index.html" : pathname}`;
    const file = Bun.file(filePath);
    return file.exists().then((ok) =>
      ok ? new Response(file) : new Response("Not found", { status: 404 }),
    );
  },
};
