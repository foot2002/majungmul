// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { type ConfigEnv, type Plugin } from "vite";
import { developmentEnvironment } from "./src/lib/ai/environment.server";

function localClientAddress(): Plugin {
  return {
    name: "local-client-address",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (!req.headers["x-real-ip"] && req.socket?.remoteAddress) {
          req.headers["x-real-ip"] = req.socket.remoteAddress.replace(/^::ffff:/, "");
        }
        next();
      });
    },
  };
}

// Only the explicit Node build and local Vite server can run FFmpeg. Replace both
// dynamic entry points before Nitro walks the Worker graph and encounters native bindings.
export function shortsRuntimeAliases(command: ConfigEnv["command"], preset: string | undefined) {
  if (command === "serve" || preset === "node-server") return [];
  return [
    {
      find: /^@\/server\/shorts-(?:encoder|job-api)$/,
      replacement: fileURLToPath(new URL("./src/server/shorts-worker.ts", import.meta.url)),
    },
  ];
}

const config = (env: ConfigEnv) =>
  defineConfig({
    tanstackStart: {
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      // nitro/vite builds from this
      server: { entry: "server" },
    },
    vite: {
      plugins: [localClientAddress()],
      // Route scanning sees server imports too; native .node binaries cannot be prebundled for browsers.
      optimizeDeps: { exclude: ["@napi-rs/canvas"] },
      resolve: { alias: shortsRuntimeAliases(env.command, process.env["NITRO_PRESET"]) },
    },
  })(env);

export default (env: ConfigEnv) => {
  if (env.command === "serve") {
    // .env is reserved for production; custom .env_dev is server-only.
    // These values are copied when the dev server starts, so restart after editing .env_dev.
    const local = developmentEnvironment(process.cwd());
    for (const [key, value] of Object.entries(local)) {
      process.env[key] = value;
    }
  }
  return config(env);
};
