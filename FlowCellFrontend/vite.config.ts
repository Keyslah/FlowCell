import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    // Retain earlier generated output; replacing the directory would bypass the Recycle Bin.
    emptyOutDir: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html")
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true
  }
});
