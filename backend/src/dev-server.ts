import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { Responder, StreamSink } from "./http";

import { baseHeaders } from "./http";
import { config } from "./config";
import { route } from "./router";

/** Local stand-in for the Lambda Function URL, including the CORS handling it does for us. */
const PORT = Number(process.env.PORT ?? 8787);

const corsHeaders = (origin: string | undefined): Record<string, string> =>
  origin && config.allowedOrigins.includes(origin)
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET, POST, PUT, DELETE",
        "access-control-max-age": "600",
        vary: "origin",
      }
    : {};

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const toResponder = (res: ServerResponse, cors: Record<string, string>): Responder => ({
  json: async (status, body) => {
    res.writeHead(status, { ...baseHeaders, ...cors, "content-type": "application/json" });
    res.end(JSON.stringify(body));
  },
  stream: (status, contentType): StreamSink => {
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    res.writeHead(status, { ...baseHeaders, ...cors, "content-type": contentType });
    res.flushHeaders();
    return {
      signal: controller.signal,
      write: (chunk) => {
        if (!controller.signal.aborted) res.write(chunk);
      },
      end: async () => {
        res.end();
      },
    };
  },
});

createServer(async (req, res) => {
  const cors = corsHeaders(req.headers.origin);
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors).end();
    return;
  }
  const url = new URL(req.url ?? "/", "http://localhost");
  await route(
    {
      method: req.method ?? "GET",
      path: url.pathname,
      headers: Object.fromEntries(
        Object.entries(req.headers).map(([name, value]) => [
          name,
          Array.isArray(value) ? value.join(", ") : value,
        ])
      ),
      body: await readBody(req),
      sourceIp: req.socket.remoteAddress ?? "unknown",
    },
    toResponder(res, cors)
  );
}).listen(PORT, () => {
  console.info(`Uni-Dictionary API listening on http://localhost:${PORT}`);
});
