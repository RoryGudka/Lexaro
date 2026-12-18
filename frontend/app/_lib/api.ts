import type { ErrorCode, ErrorResponse } from "@/_lib/contract";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(
  /\/+$/,
  ""
);

/** "NETWORK" is client-side only: the request never got a response. */
export type ClientErrorCode = ErrorCode | "NETWORK";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ClientErrorCode,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const codeForStatus = (status: number): ErrorCode => {
  if (status === 400) return "BAD_REQUEST";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMITED";
  return "INTERNAL";
};

const isErrorResponse = (value: unknown): value is ErrorResponse => {
  if (typeof value !== "object" || value === null) return false;
  const error = (value as { error?: unknown }).error;
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string"
  );
};

/** Builds an ApiError from a non-2xx response, tolerating non-JSON bodies. */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  if (isErrorResponse(body)) {
    return new ApiError(
      response.status,
      body.error.code,
      body.error.message || response.statusText
    );
  }
  return new ApiError(
    response.status,
    codeForStatus(response.status),
    response.statusText || `Request failed with status ${response.status}`
  );
}

export const isAbortError = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError";

/** Messages are English and for logs only; the UI shows localized copy chosen by `code`. */
export const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;
  return new ApiError(0, "NETWORK", "Couldn't reach the Lexaro service.");
};

export interface RequestOptions {
  token?: string | null;
  body?: unknown;
  signal?: AbortSignal;
}

export function buildHeaders(token?: string | null, json = false): Headers {
  const headers = new Headers();
  if (json) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

async function request<T>(
  method: "GET" | "PUT" | "DELETE" | "POST",
  path: string,
  { token, body, signal }: RequestOptions = {}
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: buildHeaders(token, body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw toApiError(error);
  }
  if (!response.ok) throw await errorFromResponse(response);
  // 204 No Content (e.g. DELETE /v1/me) and empty bodies resolve to undefined.
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const apiGet = <T>(path: string, options?: RequestOptions) =>
  request<T>("GET", path, options);

export const apiPut = <T>(path: string, options?: RequestOptions) =>
  request<T>("PUT", path, options);

export const apiDelete = <T>(path: string, options?: RequestOptions) =>
  request<T>("DELETE", path, options);

export const apiPost = <T>(path: string, options?: RequestOptions) =>
  request<T>("POST", path, options);
