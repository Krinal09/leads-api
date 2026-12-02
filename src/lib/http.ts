import type { FieldError } from "./validation";

export type ErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_JSON"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "INVALID_STATUS_TRANSITION"
  | "CONFLICT"
  | "INTERNAL_ERROR";

const STATUS_FOR: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  INVALID_JSON: 400,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  INVALID_STATUS_TRANSITION: 409,
  CONFLICT: 409,
  INTERNAL_ERROR: 500,
};

export class ApiError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public details?: FieldError[] | Record<string, unknown>,
  ) {
    super(message);
  }
}

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}

export function errorResponse(err: ApiError): Response {
  const extra: Record<string, string> = err.code === "UNAUTHORIZED" ? { "www-authenticate": 'ApiKey header="x-api-key"' } : {};
  return json(
    { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } },
    STATUS_FOR[err.code],
    extra,
  );
}

/** Wrap a handler: ApiErrors become clean JSON; anything else is a 500 with no internals leaked. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err);
    console.error("[leads-api] unhandled error", err);
    return errorResponse(new ApiError("INTERNAL_ERROR", "Something went wrong. Please try again."));
  }
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) throw new ApiError("INVALID_JSON", "Request body must be JSON.");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError("INVALID_JSON", "Request body is not valid JSON.");
  }
}
