// Node's own types: @vercel/node was only used for these and pins vulnerable undici/tar/path-to-regexp.
import type { IncomingMessage, ServerResponse } from "node:http";

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => unknown;

let app: ExpressHandler | null = null;

async function loadApp(): Promise<ExpressHandler> {
  if (!app) {
    // Dynamic import: Vercel compiles /api to CommonJS; server/ is ESM ("type": "module").
    await import("../server/src/lib/env.js");
    const mod = await import("../server/src/app.js");
    app = mod.default as ExpressHandler;
  }
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const expressApp = await loadApp();
  return expressApp(req, res);
}
