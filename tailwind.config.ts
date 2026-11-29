import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#06090f",
          900: "#0b1119",
          800: "#111a25",
          700: "#17222f",
        },
        line: "#1e2b3c",
        muted: "#8c9cb5",
        up: "#f2544b",
        down: "#18b98a",
        accent: "#4c8dff",
      },
    },
  },
  plugins: [],
};

export default config;
