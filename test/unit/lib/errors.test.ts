import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import {
  errorHandler,
  AppError,
  NotFoundError,
  BadRequestError,
} from "../../../src/api/errors";

/**
 * Build a tiny Hono app that uses errorHandler so we can exercise both
 * the AppError branch and the generic-Error branch in isolation.
 */
function buildApp() {
  const app = new Hono();
  app.onError(errorHandler);

  app.get("/throw-app-error", () => {
    throw new NotFoundError("thing not found");
  });

  app.get("/throw-plain-error", () => {
    throw new Error("something broke");
  });

  return app;
}

function request(app: Hono, path: string) {
  return app.fetch(new Request(`http://localhost${path}`));
}

describe("errorHandler", () => {
  it("converts AppError to RFC 9457 response", async () => {
    const app = buildApp();
    const res = await request(app, "/throw-app-error");

    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("about:blank");
    expect(body.title).toBe("Not Found");
    expect(body.status).toBe(404);
    expect(body.detail).toBe("thing not found");
    expect(body.instance).toBe("/throw-app-error");
  });

  it("converts a plain Error to a 500 RFC 9457 response", async () => {
    const app = buildApp();
    const res = await request(app, "/throw-plain-error");

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("about:blank");
    expect(body.title).toBe("Internal Server Error");
    expect(body.status).toBe(500);
    expect(body.detail).toBe("An unexpected error occurred");
    expect(body.instance).toBe("/throw-plain-error");
  });
});

describe("AppError subclasses", () => {
  it("NotFoundError has status 404", () => {
    const err = new NotFoundError("gone");
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(404);
    expect(err.title).toBe("Not Found");
  });

  it("BadRequestError has status 400", () => {
    const err = new BadRequestError("bad");
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(400);
    expect(err.title).toBe("Bad Request");
  });
});
