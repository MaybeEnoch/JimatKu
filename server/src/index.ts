import { openDatabase } from "./db/index.js";
import { seedIfEmptyDb } from "./db/seed.js";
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
});
