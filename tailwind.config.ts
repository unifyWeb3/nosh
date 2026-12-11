import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#18221d",
        paper: "#f6f2e9",
        forest: "#123e31",
        moss: "#245646",
        leaf: "#3d7a61",
        clay: "#bd5b3b",
        sand: "#e7dfcd",
        gold: "#c49b4a",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(24,34,29,0.06), 0 18px 40px -28px rgba(24,34,29,0.45)",
      },
    },
  },
  plugins: [],
};

export default config;
