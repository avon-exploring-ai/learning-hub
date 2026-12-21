import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * Dev only: serve the local encrypted vault folder.
 *   GET /__vault/<file>       raw bytes
 *   GET/PUT /__vault-api/<file> JSON {sha, content} with the same
 *   only-if-unchanged rule as GitHub's contents API.
 */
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
      server.middlewares.use("/__vault-api/", (req, res) => {
        const name = decodeURIComponent((req.url ?? "").split("?")[0].replace(/^\//, ""));
        if (!/^[\w-]+\.\w+$/.test(name)) {
          res.statusCode = 400;
          return res.end();
        }
        const file = path.join(dir, name);
        const shaOf = (b: Buffer) => createHash("sha256").update(b).digest("hex");
        const current = existsSync(file) ? readFileSync(file) : null;
        res.setHeader("Content-Type", "application/json");
        if (req.method === "GET") {
          if (!current) {
            res.statusCode = 404;
            return res.end("{}");
          }
          return res.end(JSON.stringify({ sha: shaOf(current), content: current.toString("base64") }));
        }
        if (req.method !== "PUT") {
          res.statusCode = 405;
          return res.end();
        }
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          const { content, sha } = JSON.parse(body) as { content: string; sha: string | null };
          if ((current ? shaOf(current) : null) !== sha) {
            res.statusCode = 409;
            return res.end("{}");
          }
          const bytes = Buffer.from(content, "base64");
          writeFileSync(`${file}.tmp`, bytes);
          renameSync(`${file}.tmp`, file);
          res.end(JSON.stringify({ sha: shaOf(bytes) }));
        });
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
    "connect-src 'self' https://api.github.com https://www.youtube.com",
    "frame-src https://www.youtube-nocookie.com",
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
