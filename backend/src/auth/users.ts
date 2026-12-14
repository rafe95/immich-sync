/** The user table is kept only as the owner of all data; the lean build has one implicit local user. */

import type { SQL } from "bun";

export type Role = "admin" | "user";
export type User = {
  id: string;
  username: string;
  role: Role;
  createdAt: string;
};

export type UserStore = {
  count(): Promise<number>;
  /** Atomically creates the first admin and claims unowned rows; null when any user already exists. */
  createFirstAdmin(username: string, hash: string): Promise<User | null>;
  get(id: string): Promise<User | null>;
  list(): Promise<User[]>;
};

export function memoryUserStore(): UserStore {
  const rows = new Map<string, User>();
  return {
    async count() {
      return rows.size;
    },
    async createFirstAdmin(username, _hash) {
      if (rows.size > 0) return null;
      const row: User = { id: crypto.randomUUID(), username: username.toLowerCase(), role: "admin", createdAt: new Date().toISOString() };
      rows.set(row.id, row);
      return { ...row };
    },
    async get(id) {
      const r = rows.get(id);
      return r ? { ...r } : null;
    },
    async list() {
      return [...rows.values()].map((r) => ({ ...r }));
    },
  };
}

function pgCode(err: unknown): string | undefined {
  return (err as { errno?: string; code?: string })?.errno ?? (err as { code?: string })?.code;
}

/** Serializes every operation that creates the first user. */
const USERS_LOCK = 7_355_608;

const COLS = "id, username, role, created_at";
const toUser = (r: any): User => ({
  id: r.id,
  username: r.username,
  role: r.role,
  createdAt: new Date(r.created_at).toISOString(),
});

export function pgUserStore(sql: SQL): UserStore {
  return {
    async count() {
      const [r] = await sql`select count(*)::int as n from users`;
      return r.n;
    },
    async createFirstAdmin(username, hash) {
      try {
        return await sql.begin(async (tx) => {
          await tx.unsafe(`select pg_advisory_xact_lock(${USERS_LOCK})`);
          const [{ n }] = await tx.unsafe(`select count(*)::int as n from users`);
          if (n > 0) return null;
          const [r] = await tx.unsafe(`insert into users (username, role, password_hash) values ($1, 'admin', $2) returning ${COLS}`, [username.toLowerCase(), hash]);
          await tx.unsafe(`update instances set owner_id = $1 where owner_id is null`, [r.id]);
          await tx.unsafe(`update jobs set owner_id = $1 where owner_id is null`, [r.id]);
          await tx.unsafe(`update runs set owner_id = $1 where owner_id is null`, [r.id]);
          return toUser(r);
        });
      } catch (err) {
        if (pgCode(err) === "23505") return null; // lost a race with another creator
        throw err;
      }
    },
    async get(id) {
      const [r] = await sql.unsafe(`select ${COLS} from users where id = $1`, [id]);
      return r ? toUser(r) : null;
    },
    async list() {
      return (await sql.unsafe(`select ${COLS} from users order by created_at, id`)).map(toUser);
    },
  };
}
