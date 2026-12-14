/** Resolves the one implicit owner of the lean (no-login) build. */

import { randomBytes } from "node:crypto";
import type { LocalUser } from "./local-auth.ts";
import type { UserStore } from "./users.ts";

export const LOCAL_USERNAME = "local";

const toLocal = (u: { id: string; username: string }): LocalUser => ({ id: u.id, username: u.username });

/** The oldest admin when any user exists (a database from the full build keeps its data); otherwise creates `local`. */
export async function resolveLocalOwner(users: UserStore): Promise<LocalUser> {
  const existing = await oldestAdmin(users);
  if (existing) return existing;
  // Not a valid password hash of any kind, so nothing can ever verify against it.
  const created = await users.createFirstAdmin(LOCAL_USERNAME, `!unusable:${randomBytes(32).toString("hex")}`);
  if (created) return toLocal(created);
  const raced = await oldestAdmin(users); // another process created the first user meanwhile
  if (raced) return raced;
  throw new Error("Could not resolve the local owner: users exist but none is an administrator.");
}

async function oldestAdmin(users: UserStore): Promise<LocalUser | null> {
  const all = (await users.list()).filter((u) => u.role === "admin");
  all.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  return all[0] ? toLocal(all[0]) : null;
}
