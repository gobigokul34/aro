import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const wasmHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
  "Permissions-Policy": "microphone=(self)",
};

export default defineConfig({
  plugins: [react()],
  server: {
    headers: wasmHeaders,
  },
  preview: {
    headers: wasmHeaders,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-motion": ["framer-motion", "gsap"],
          "vendor-charts": ["recharts"],
          "vendor-supabase": ["@supabase/supabase-js"],
        },
      },
    },
  },
});
