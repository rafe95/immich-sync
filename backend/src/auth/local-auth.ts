/**
 * Lean branch: no accounts. Every API request runs as one implicit local owner, resolved once at startup.
 * The only request guard left is a same-origin check on state-changing requests (replaces CSRF tokens).
 *
 * CONTRACT (shared by backend routes and tests; implemented by the backend agent):
 * - `LocalUser` is the single owner every store call uses (`ctx.user.id`).
 * - `AuthContext` is what route handlers receive: `{ user, write }`; `write` simply runs the work.
 * - `createLocalAuth(owner).protect(handler)` wraps a route handler:
 *   for methods other than GET/HEAD/OPTIONS, when an `Origin` header is present and its host differs from the
 *   request's `Host` header, it answers 403 `{ message: "Cross-site request refused." }` without calling the handler.
 *   Requests without `Origin` (curl, same-origin GETs) pass. `HttpError` thrown by the handler becomes its JSON response.
 * - `resolveLocalOwner(users)` (in local-owner.ts): oldest admin if any user exists, otherwise creates `local` (admin)
 *   with an unusable password hash. Idempotent across restarts.
 *
 * Removed API routes on this branch: /api/setup, /api/setup/status, /api/auth/*, /api/users, /api/users/:id,
 * /api/users/:id/data. /api/settings/retention is available to the local owner (no admin check).
 */

import { HttpError, errorResponse, json } from "../http.ts";

export type LocalUser = { id: string; username: string };

export type OwnerWrite = <T>(work: () => Promise<T>) => Promise<T>;

export type AuthContext = { user: LocalUser; write: OwnerWrite };

export type Handler<R extends Request> = (req: R, ctx: AuthContext) => Response | Promise<Response>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function crossSite(req: Request): boolean {
  if (SAFE_METHODS.has(req.method)) return false;
  const origin = req.headers.get("origin");
  if (origin === null) return false;
  try {
    return new URL(origin).host !== req.headers.get("host");
  } catch {
    return true; // unparsable, e.g. "null"
  }
}

export function createLocalAuth(owner: LocalUser): { protect<R extends Request>(handler: Handler<R>): (req: R) => Promise<Response> } {
  const ctx: AuthContext = { user: owner, write: (work) => work() };
  return {
    protect: (handler) => async (req) => {
      if (crossSite(req)) return json({ message: "Cross-site request refused." }, 403);
      try {
        return await handler(req, ctx);
      } catch (err) {
        if (err instanceof HttpError) return errorResponse(err);
        throw err;
      }
    },
  };
}
