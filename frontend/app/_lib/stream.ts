import { API_URL, ApiError, buildHeaders, errorFromResponse, isAbortError, toApiError } from "@/_lib/api";
import type { AskRequest, LookupRequest, StreamEvent } from "@/_lib/contract";

interface StreamOptions {
  token?: string | null;
  signal?: AbortSignal;
  /** Called with each chunk of output text. */
  onText: (text: string) => void;
}

/**
 * POSTs to a streaming endpoint and feeds each text delta to onText.
 * Pre-flight and mid-stream failures throw an ApiError; aborting rejects with an AbortError.
 */
async function streamText(path: string, body: unknown, { token, signal, onText }: StreamOptions) {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: buildHeaders(token, true),
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw toApiError(error);
  }
  if (!response.ok) throw await errorFromResponse(response);
  if (!response.body) throw new ApiError(0, "NETWORK", "The service returned an empty response.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamError: ApiError | null = null;

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    let event: StreamEvent;
    try {
      event = JSON.parse(line) as StreamEvent;
    } catch {
      return;
    }
    if (event.type === "delta") onText(event.text);
    else if (event.type === "error") streamError = new ApiError(200, event.code, event.message);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(handleLine);
    }
    handleLine(buffer + decoder.decode());
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw error;
    throw toApiError(error);
  } finally {
    reader.releaseLock();
  }
  if (streamError) throw streamError;
}

export const streamLookup = (body: LookupRequest, options: StreamOptions) =>
  streamText("/v1/lookup", body, options);

export const streamAsk = (body: AskRequest, options: StreamOptions) => streamText("/v1/ask", body, options);
