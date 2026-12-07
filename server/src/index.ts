import { openDatabase } from "./db/index.js";
import { seedIfEmptyDb } from "./db/seed.js";
import { scheduleDemoFill } from "./demo/autoFill.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { failInterruptedJobs } from "./ai/extractPolicy.js";
import { failInterruptedReceipts } from "./ai/extractReceipt.js";

const database = openDatabase();
// A public demo server always has the Demo profile; locally the database starts empty
// and the web app offers "Demo" or "Create profile".
if (env.DEMO_ONLY) {
  seedIfEmptyDb(database);
  // A volume from before profiles existed holds the old seeded Aina as user 1: it is the Demo.
  database.prepare("UPDATE users SET is_demo = 1 WHERE id = 1 AND name = 'Aina Rahman' AND is_demo = 0").run();
}
failInterruptedJobs();
failInterruptedReceipts();

const port = env.PORT;
createApp().listen(port, "0.0.0.0", () => {
  console.log(`JimatKu server listening on http://localhost:${port}`);
  // A Demo without sample data fills itself: a public demo's first start or new volume, or a fill cut short by a restart.
  const demo = database.prepare("SELECT id FROM users WHERE is_demo = 1 ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  const has = (table: "receipts" | "transactions") => database.prepare(`SELECT 1 FROM ${table} WHERE user_id = ? LIMIT 1`).get(demo?.id) !== undefined;
  if (demo && !has("receipts") && (env.DEMO_ONLY || !has("transactions"))) scheduleDemoFill(demo.id);
});
