import colors from "tailwindcss/colors";
import plugin from "tailwindcss/plugin";

/**
 * Light and dark theme through CSS variables: every colour below reads `--c-<family>-<shade>`
 * (space-separated RGB), which :root sets for light and `.dark` overrides. Pages keep using
 * classes like bg-stone-100 or text-amber-800 and follow the theme without per-component work.
 */
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

const hexToRgb = (hex) => {
  const h = hex.replace("#", "");
  return `${parseInt(h.slice(0, 2), 16)} ${parseInt(h.slice(2, 4), 16)} ${parseInt(h.slice(4, 6), 16)}`;
};

const BRAND = {
  50: "#f0fdf9", 100: "#dcfce9", 200: "#bbf7d4", 300: "#86efc0", 400: "#4ade9f",
  500: "#22c98a", 600: "#10b07c", 700: "#059069", 800: "#047557", 900: "#065f46",
};
// Brand keeps its solid shades (buttons, links) and flips only the tints and the dark text shades.
const BRAND_DARK = {
  50: "#06241b", 100: "#0a3326", 200: "#11503a", 300: "#1a7a57", 400: "#4ade9f",
  500: "#22c98a", 600: "#10b07c", 700: "#2fd09a", 800: "#86efc0", 900: "#bbf7d4",
};

// Neutrals mirror the whole ramp; coloured families flip tints and dark text, keep the solid middle.
const MIRROR = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 600, 500: 500, 600: 400, 700: 300, 800: 200, 900: 100 };
const ACCENT_DARK = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 400, 500: 500, 600: 600, 700: 300, 800: 200, 900: 100 };

const NEUTRALS = ["stone", "slate"];
const ACCENTS = ["amber", "emerald", "rose", "red", "violet", "sky"];

const light = {};
const dark = {};
const themeColors = {};

for (const family of [...NEUTRALS, ...ACCENTS]) {
  themeColors[family] = {};
  const map = NEUTRALS.includes(family) ? MIRROR : ACCENT_DARK;
  for (const shade of SHADES) {
    const name = `--c-${family}-${shade}`;
    light[name] = hexToRgb(colors[family][shade]);
    dark[name] = hexToRgb(colors[family][map[shade]]);
    themeColors[family][shade] = `rgb(var(${name}) / <alpha-value>)`;
  }
}
themeColors.brand = {};
for (const shade of SHADES) {
  light[`--c-brand-${shade}`] = hexToRgb(BRAND[shade]);
  dark[`--c-brand-${shade}`] = hexToRgb(BRAND_DARK[shade]);
  themeColors.brand[shade] = `rgb(var(--c-brand-${shade}) / <alpha-value>)`;
}

const SURFACE = {
  "--c-mist": ["245 247 245", "11 20 17"],
  "--c-surface": ["255 255 255", "20 33 28"],
  // The one solid green panel (Home totals): dark enough for white text in both themes.
  "--c-panel": ["6 95 70", "11 69 52"],
  "--c-ink": ["15 42 36", "230 242 236"],
  "--c-ink-soft": ["68 96 79", "169 194 180"],
  "--c-ink-faint": ["138 161 146", "120 143 129"],
};
for (const [name, [l, d]] of Object.entries(SURFACE)) {
  light[name] = l;
  dark[name] = d;
}

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: { relative: true, files: ["./index.html", "./src/**/*.{ts,tsx}"] },
  theme: {
    extend: {
      fontFamily: {
        sans: ["Plus Jakarta Sans", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        ...themeColors,
        mist: "rgb(var(--c-mist) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        panel: { DEFAULT: "rgb(var(--c-panel) / <alpha-value>)", soft: "#bbf7d4", good: "#86efc0", bad: "#fecdd3" },
        ink: {
          DEFAULT: "rgb(var(--c-ink) / <alpha-value>)",
          soft: "rgb(var(--c-ink-soft) / <alpha-value>)",
          faint: "rgb(var(--c-ink-faint) / <alpha-value>)",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 42, 36, 0.04), 0 4px 16px -4px rgba(15, 42, 36, 0.08)",
        pop: "0 8px 24px -8px rgba(5, 144, 105, 0.40)",
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ":root": light, ".dark": { ...dark, "color-scheme": "dark" } });
    }),
  ],
};
