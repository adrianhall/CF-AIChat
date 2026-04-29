import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./index";
import { UserRepository } from "../repositories/user";
import { generateUlid } from "../lib/ulid";
import { UnauthorizedError } from "./errors";

/**
 * Header set by Cloudflare Access on every authenticated request.
 * Contains the email address of the authenticated user.
 */
const ACCESS_EMAIL_HEADER = "cf-access-authenticated-user-email";

/**
 * Hono middleware that extracts the authenticated user from the
 * Cloudflare Access email header and performs find-or-create
 * against the users table.
 *
 * Skips the /api/health endpoint so monitoring tools can reach it
 * even when Access is not in the request path.
 */
export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  // Allow health checks through without authentication
  if (c.req.path === "/api/health") {
    return next();
  }

  const email = c.req.header(ACCESS_EMAIL_HEADER);
  if (!email) {
    throw new UnauthorizedError("Missing Cf-Access-Authenticated-User-Email header");
  }

  const repo = new UserRepository(c.get("db"));

  let user = await repo.findByEmail(email);
  if (!user) {
    user = await repo.create({ id: generateUlid(), email });
  }

  c.set("user", user);
  await next();
};
