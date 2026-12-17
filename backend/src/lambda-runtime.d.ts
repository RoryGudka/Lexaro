import type { Context } from "aws-lambda";
import type { Writable } from "node:stream";

/** Globals injected by the Lambda Node.js runtime for response streaming. */
declare global {
  namespace awslambda {
    type ResponseStream = Writable;

    function streamifyResponse<TEvent>(
      handler: (event: TEvent, responseStream: ResponseStream, context: Context) => Promise<void>
    ): (event: TEvent, context: Context) => Promise<void>;

    namespace HttpResponseStream {
      function from(
        stream: ResponseStream,
        metadata: { statusCode: number; headers?: Record<string, string> }
      ): ResponseStream;
    }
  }
}

export {};
