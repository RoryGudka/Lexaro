import type { ErrorCode } from "./contract";

const statusByCode: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  DAILY_LIMIT: 429,
  MONTHLY_LIMIT: 429,
  CAPACITY: 503,
  RATE_LIMITED: 429,
  UPSTREAM: 502,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status ?? statusByCode[code];
  }
}

export const toAppError = (error: unknown): AppError => {
  if (error instanceof AppError) return error;
  console.error("Unhandled error", error);
  return new AppError("INTERNAL", "Something went wrong. Please try again.");
};
