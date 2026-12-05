import { fileURLToPath } from "node:url";

// Point Tailwind at its config explicitly, so the web app builds the same way
// whichever folder Vite is started from (Tailwind otherwise looks in the current folder).
export default {
  plugins: {
    tailwindcss: { config: fileURLToPath(new URL("./tailwind.config.js", import.meta.url)) },
    autoprefixer: {},
  },
};
