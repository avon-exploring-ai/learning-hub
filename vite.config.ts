import { createReadStream, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** Dev only: serve the local encrypted vault folder at /__vault/<file>. */
function devVault(): Plugin {
  const dir = process.env.LH_VAULT_DIR ?? path.join(os.homedir(), "Documents/learning-hub-data");
  return {
    name: "dev-vault",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__vault/", (req, res) => {
        const name = decodeURIComponent((req.url ?? "").split("?")[0].replace(/^\//, ""));
        const file = path.join(dir, name);
        if (!/^[\w-]+\.\w+$/.test(name) || !existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("Cache-Control", "no-store");
        createReadStream(file).pipe(res);
      });
    },
  };
}

/** Production only: lock down what the page may load and talk to. */
function contentSecurityPolicy(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: https:",
    "connect-src 'self' https://api.github.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "csp",
    apply: "build",
    transformIndexHtml: (html) =>
      html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
  };
}

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    devVault(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script",
      includeAssets: ["icons/*.png"],
      manifest: {
        name: "Learning Hub",
        short_name: "Learning Hub",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#fbfaf7",
        theme_color: "#fbfaf7",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,webmanifest}"],
        // Only the app itself is cached by the service worker; notes are cached
        // encrypted in IndexedDB by the app.
        runtimeCaching: [],
      },
    }),
  ],
});
