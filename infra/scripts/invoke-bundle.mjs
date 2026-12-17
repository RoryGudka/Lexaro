// Loads the synthesized Lambda bundle with a minimal emulation of the
// response-streaming runtime and prints the responses for a few routes.
// Usage: node scripts/invoke-bundle.mjs (after `cdk synth`)
import { Writable } from "node:stream";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const assetDir = fs
  .readdirSync("cdk.out")
  .filter((name) => name.startsWith("asset.") && fs.existsSync(path.join("cdk.out", name, "index.js")))
  .map((name) => path.resolve("cdk.out", name))
  // The newest bundle is the one the last synth produced.
  .sort((a, b) => fs.statSync(path.join(b, "index.js")).mtimeMs - fs.statSync(path.join(a, "index.js")).mtimeMs)[0];

globalThis.awslambda = {
  streamifyResponse: (fn) => fn,
  HttpResponseStream: {
    from: (stream, metadata) => {
      stream.metadata = metadata;
      return stream;
    },
  },
};

// Lambda loads the asset as CommonJS; here it sits under infra's "type": "module".
const bundle = path.join(os.tmpdir(), "uni-dictionary-bundle.cjs");
fs.copyFileSync(path.join(assetDir, "index.js"), bundle);
const { handler } = createRequire(import.meta.url)(bundle);

const invoke = async (method, rawPath, { body, headers = {} } = {}) => {
  let output = "";
  const stream = new Writable({
    write(chunk, _enc, done) {
      output += chunk.toString();
      done();
    },
  });
  await handler(
    {
      rawPath,
      headers,
      body,
      isBase64Encoded: false,
      requestContext: { http: { method, sourceIp: "203.0.113.7" } },
    },
    stream
  );
  console.log(`${method} ${rawPath} -> ${stream.metadata?.statusCode}`, output.slice(0, 400));
};

await invoke("GET", "/health");
await invoke("GET", "/v1/me");
await invoke("GET", "/v1/me", { headers: { authorization: "Bearer not-a-jwt" } });
await invoke("POST", "/v1/lookup", { body: "{bad json" });
await invoke("POST", "/v1/lookup", { body: JSON.stringify({ nativeLanguage: "English", targetLanguage: "Japanese" }) });
await invoke("POST", "/v1/ask", {
  body: JSON.stringify({ nativeLanguage: "English", targetLanguage: "Japanese", query: "x", result: "{}", messages: [{ role: "assistant", content: "hi" }] }),
});
await invoke("DELETE", "/v1/nothing");
