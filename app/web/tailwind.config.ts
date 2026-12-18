import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#090A0C",
        surface: "#0E1013",
        panel: "#131519",
        elevated: "#181B20",
        line: "#23262D",
        silver: "#C5C9D1",
        slate: "#8B919C",
        // Legacy accent tokens kept for existing class names, remapped to neutral ink.
        lavender: "#D5D8DE",
        "lavender-deep": "#E6E8EC",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "-apple-system", "sans-serif"],
        display: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "none",
        card: "none",
      },
    },
  },
  plugins: [],
};

export default config;
