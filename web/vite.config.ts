import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

declare const process: { env: Record<string, string | undefined> };

// JIMATKU_API_URL lets a second copy of the app run against another API port.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": process.env.JIMATKU_API_URL ?? "http://localhost:4000",
    },
  },
});
