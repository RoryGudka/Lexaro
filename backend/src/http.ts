export interface HttpRequest {
  method: string;
  path: string;
  /** Lower-cased header names. */
  headers: Record<string, string | undefined>;
  body: string;
  sourceIp: string;
}

export interface StreamSink {
  write(chunk: string): void;
  end(): Promise<void>;
  /** Aborted when the client disconnects (where the runtime can detect it). */
  readonly signal: AbortSignal;
}

export interface Responder {
  json(status: number, body: unknown): Promise<void>;
  stream(status: number, contentType: string): StreamSink;
}

export const baseHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
