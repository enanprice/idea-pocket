// Build settings. The PWA plugin writes the service worker that lets Twiceover open with no signal.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// BASE is the folder the app is served from: "/" on Vercel, "/idea-pocket/" on GitHub Pages.
const base = process.env.BASE || "/";

export default defineConfig({
  base,
  build: { rollupOptions: { input: { main: "index.html", webDemo: "web-demo.html" } } },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate", // new versions install themselves the next time you open the app
      includeAssets: ["icon-180.png"],
      manifest: {
        name: "Twiceover",
        short_name: "Twiceover",
        description: "Give every idea a twiceover. Say it now, look at it again later with a clear head, and choose what to start.",
        start_url: base,
        scope: base,
        display: "standalone",
        background_color: "#0d1110",
        theme_color: "#0d1110",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: { globPatterns: ["**/*.{js,wasm,css,html}", "**/fraunces-latin-wght-normal-*.woff2"], importScripts: ["push-sw.js"], navigateFallbackDenylist: [/\/api\//, /web-demo/, /\/old\//, /\/app\//], globIgnores: ["**/web-demo.html", "**/webDemo-*"] } // the 3D demo is not part of the offline app
    })
  ]
});
