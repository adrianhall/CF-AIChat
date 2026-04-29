import type { Context, ErrorHandler } from "hono";

/**
 * RFC 9457 Problem Details shape.
 */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
}

/**
 * Application error that maps to an RFC 9457 Problem Details response.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    public readonly detail: string,
  ) {
    super(detail);
    this.name = "AppError";
  }
}

export class NotFoundError extends AppError {
  constructor(detail: string) {
    super(404, "Not Found", detail);
  }
}

export class UnauthorizedError extends AppError {
  constructor(detail: string) {
    super(401, "Unauthorized", detail);
  }
}

export class ForbiddenError extends AppError {
  constructor(detail: string) {
    super(403, "Forbidden", detail);
  }
}

export class BadRequestError extends AppError {
  constructor(detail: string) {
    super(400, "Bad Request", detail);
  }
}

/**
 * Build a Problem Details JSON response.
 */
export function problemResponse(
  c: Context,
  status: number,
  title: string,
  detail: string,
): Response {
  const body: ProblemDetails = {
    type: "about:blank",
    title,
    status,
    detail,
    instance: new URL(c.req.url).pathname,
  };
  return c.json(body, status as Parameters<typeof c.json>[1]);
}

/**
 * Hono onError handler that converts AppError instances to RFC 9457 responses.
 */
export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof AppError) {
    return problemResponse(c, err.status, err.title, err.detail);
  }
  console.error("Unhandled error:", err);
  return problemResponse(c, 500, "Internal Server Error", "An unexpected error occurred");
};
