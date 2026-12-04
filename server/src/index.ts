import { openDatabase } from "./db/index.js";
import { seedIfEmptyDb } from "./db/seed.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";

openDatabase();
seedIfEmptyDb(openDatabase());

const port = env.PORT;
createApp().listen(port, () => {
  console.log(`JimatKu server listening on http://localhost:${port}`);
});
