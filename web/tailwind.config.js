/** @type {import('tailwindcss').Config} */
export default {
  content: { relative: true, files: ["./index.html", "./src/**/*.{ts,tsx}"] },
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
      },
      colors: {
        mist: "#f5f7f5",
        brand: {
          50: "#f0fdf9",
          100: "#dcfce9",
          200: "#bbf7d4",
          300: "#86efc0",
          400: "#4ade9f",
          500: "#22c98a",
          600: "#10b07c",
          700: "#059069",
          800: "#047557",
          900: "#065f46",
        },
        ink: {
          DEFAULT: "#0f2a24",
          soft: "#44604f",
          faint: "#8aa192",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 42, 36, 0.04), 0 4px 16px -4px rgba(15, 42, 36, 0.08)",
        pop: "0 8px 24px -8px rgba(5, 144, 105, 0.40)",
      },
    },
  },
  plugins: [],
};
