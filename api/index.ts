import type { IncomingMessage, ServerResponse } from "http";
import { createApiApp } from "../server/app.js";

const app = createApiApp();

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
) {
  if (req.url && req.url.includes("__apiPath=")) {
    const parsed = new URL(req.url, "http://localhost");
    const targetPath = parsed.searchParams.get("__apiPath");
    parsed.searchParams.delete("__apiPath");
    const qs = parsed.searchParams.toString();
    if (targetPath) {
      req.url = qs ? `${targetPath}?${qs}` : targetPath;
    }
  }

  return app(
    req as unknown as Parameters<typeof app>[0],
    res as unknown as Parameters<typeof app>[1]
  );
}
