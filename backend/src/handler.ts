import type { HttpRequest, Responder, StreamSink } from "./http";

import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { baseHeaders } from "./http";
import { route } from "./router";

const toRequest = (event: APIGatewayProxyEventV2): HttpRequest => ({
  method: event.requestContext.http.method,
  path: event.rawPath,
  headers: Object.fromEntries(
    Object.entries(event.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value])
  ),
  body: event.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body
    : "",
  sourceIp: event.requestContext.http.sourceIp,
});

const finish = (stream: awslambda.ResponseStream) =>
  new Promise<void>((resolve) => stream.end(resolve));

/** CORS is configured on the Function URL itself, so no CORS headers are set here. */
const toResponder = (responseStream: awslambda.ResponseStream): Responder => ({
  json: async (statusCode, body) => {
    const stream = awslambda.HttpResponseStream.from(responseStream, {
      statusCode,
      headers: { ...baseHeaders, "content-type": "application/json" },
    });
    stream.write(JSON.stringify(body));
    await finish(stream);
  },
  stream: (statusCode, contentType): StreamSink => {
    const controller = new AbortController();
    const stream = awslambda.HttpResponseStream.from(responseStream, {
      statusCode,
      headers: { ...baseHeaders, "content-type": contentType },
    });
    stream.on("error", () => controller.abort());
    stream.on("close", () => controller.abort());
    return {
      signal: controller.signal,
      write: (chunk) => {
        if (!controller.signal.aborted) stream.write(chunk);
      },
      end: () => finish(stream),
    };
  },
});

export const handler = awslambda.streamifyResponse<APIGatewayProxyEventV2>(
  async (event, responseStream) => {
    await route(toRequest(event), toResponder(responseStream));
  }
);
