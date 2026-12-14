import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError, resolveSecretKey } from "../src/config.ts";
import { createLocalAuth } from "../src/auth/local-auth.ts";
import { resolveLocalOwner } from "../src/auth/local-owner.ts";
import { memoryUserStore, type User, type UserStore } from "../src/auth/users.ts";
import { HttpError } from "../src/http.ts";

describe("resolveLocalOwner", () => {
  test("creates `local` when there are no users, and is idempotent", async () => {
    const users = memoryUserStore();
    const first = await resolveLocalOwner(users);
    expect(first.username).toBe("local");
    expect(await resolveLocalOwner(users)).toEqual(first);
    expect(await users.count()).toBe(1);
    expect((await users.get(first.id))!.role).toBe("admin");
  });

  test("adopts the oldest admin of an existing database", async () => {
    const mk = (id: string, username: string, role: "admin" | "user", createdAt: string): User => ({ id, username, role, createdAt });
    const rows = [
      mk("3", "newer-admin", "admin", "2026-03-01T00:00:00Z"),
      mk("1", "oldest-user", "user", "2026-01-01T00:00:00Z"),
      mk("2", "older-admin", "admin", "2026-02-01T00:00:00Z"),
    ];
    const users: UserStore = {
      count: async () => rows.length,
      createFirstAdmin: async () => {
        throw new Error("must not create");
      },
      get: async (id) => rows.find((r) => r.id === id) ?? null,
      list: async () => rows,
    };
    expect(await resolveLocalOwner(users)).toEqual({ id: "2", username: "older-admin" });
  });

  test("re-reads when another process created the first user meanwhile", async () => {
    const real = memoryUserStore();
    let raced = false;
    const users: UserStore = {
      ...real,
      list: async () => (raced ? real.list() : []),
      createFirstAdmin: async (name, hash) => {
        await real.createFirstAdmin("someone-else", hash); // the other process wins
        raced = true;
        return null;
      },
    };
    expect((await resolveLocalOwner(users)).username).toBe("someone-else");
  });

  test("fails when users exist but none is an admin", async () => {
    const users: UserStore = {
      count: async () => 1,
      createFirstAdmin: async () => null,
      get: async () => null,
      list: async () => [{ id: "1", username: "u", role: "user", createdAt: "2026-01-01T00:00:00Z" }],
    };
    await expect(resolveLocalOwner(users)).rejects.toThrow("administrator");
  });
});

describe("createLocalAuth.protect", () => {
  const owner = { id: "owner-1", username: "local" };
  const run = async (req: Request) => {
    let called = 0;
    const res = await createLocalAuth(owner).protect((_r, ctx) => {
      called++;
      expect(ctx.user).toEqual(owner);
      return Response.json({ ok: true });
    })(req);
    return { res, called };
  };
  const req = (method: string, origin?: string) => new Request("http://nas.local:8080/api/x", { method, headers: { host: "nas.local:8080", ...(origin ? { origin } : {}) } });

  test("same-origin POST passes", async () => {
    const { res, called } = await run(req("POST", "http://nas.local:8080"));
    expect(res.status).toBe(200);
    expect(called).toBe(1);
  });

  test("foreign Origin POST is refused and the handler is not called", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const { res, called } = await run(req(method, "http://evil.example"));
      expect([method, res.status]).toEqual([method, 403]);
      expect(await res.json()).toEqual({ message: "Cross-site request refused." });
      expect(called).toBe(0);
    }
    // same host name on another port is another origin
    expect((await run(req("POST", "http://nas.local:9999"))).res.status).toBe(403);
  });

  test("an unparsable Origin such as null is refused", async () => {
    const { res, called } = await run(req("POST", "null"));
    expect(res.status).toBe(403);
    expect(called).toBe(0);
  });

  test("no Origin passes (curl, scheduled tools)", async () => {
    expect((await run(req("POST"))).res.status).toBe(200);
  });

  test("GET with a foreign Origin passes", async () => {
    const { res, called } = await run(req("GET", "http://evil.example"));
    expect(res.status).toBe(200);
    expect(called).toBe(1);
  });

  test("write just runs the work; HttpError becomes its JSON response; other errors propagate", async () => {
    const auth = createLocalAuth(owner);
    const wrote = await auth.protect(async (_r, ctx) => Response.json({ v: await ctx.write(async () => 7) }))(req("POST"));
    expect(await wrote.json()).toEqual({ v: 7 });
    const refused = await auth.protect(() => {
      throw new HttpError(409, "nope", { code: "x" });
    })(req("POST"));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ message: "nope", code: "x" });
    await expect(auth.protect(() => {
      throw new Error("boom");
    })(req("GET"))).rejects.toThrow("boom");
  });
});

describe("resolveSecretKey", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });
  const tmp = async () => {
    const d = await mkdtemp(join(tmpdir(), "immich-sync-key-"));
    dirs.push(d);
    return d;
  };

  test("generates <dataDir>/secret.key with mode 600, reuses it, and never logs the key", async () => {
    const dataDir = join(await tmp(), "nested", "data"); // created recursively
    const logs: string[] = [];
    const key = await resolveSecretKey({ secretKey: null, dataDir }, { log: (m) => logs.push(m) });
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    const path = join(dataDir, "secret.key");
    expect((await readFile(path, "utf8")).trim()).toBe(key);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain(path);
    expect(logs.join("\n")).not.toContain(key);
    const again = await resolveSecretKey({ secretKey: null, dataDir }, { log: (m) => logs.push(m) });
    expect(again).toBe(key);
    expect(logs).toHaveLength(1); // nothing new generated
  });

  test("SECRET_KEY from the environment wins and touches no file", async () => {
    const dataDir = join(await tmp(), "data");
    const env = "e".repeat(40);
    expect(await resolveSecretKey({ secretKey: env, dataDir })).toBe(env);
    await expect(stat(dataDir)).rejects.toThrow();
  });

  test("a too-short key file fails with a clear error", async () => {
    const dataDir = await tmp();
    await writeFile(join(dataDir, "secret.key"), "short\n");
    await expect(resolveSecretKey({ secretKey: null, dataDir })).rejects.toBeInstanceOf(ConfigError);
    await expect(resolveSecretKey({ secretKey: null, dataDir })).rejects.toThrow("secret.key");
  });
});
