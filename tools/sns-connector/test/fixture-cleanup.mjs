import { rm } from "node:fs/promises";

export function closeServer(server) {
  server.closeAllConnections?.();
  return Promise.race([
    new Promise((resolve) => server.close(resolve)),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
}

export function removeFixture(path) {
  return rm(path, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
}
