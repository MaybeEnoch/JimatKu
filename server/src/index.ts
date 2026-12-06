import { openDatabase } from "./db/index.js";
import { seedIfEmptyDb } from "./db/seed.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { failInterruptedJobs } from "./ai/extractPolicy.js";
import { failInterruptedReceipts } from "./ai/extractReceipt.js";

seedIfEmptyDb(openDatabase());
failInterruptedJobs();
failInterruptedReceipts();

const port = env.PORT;
createApp().listen(port, "0.0.0.0", () => {
  console.log(`JimatKu server listening on http://localhost:${port}`);
});
