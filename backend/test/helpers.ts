import { memoryInstanceStore, type InstanceStore } from "../src/instances/store.ts";
import { memoryJobStore, type JobStore } from "../src/jobs/store.ts";
import { memoryRunStore, type RunStore } from "../src/runs/store.ts";
import { unwiredExecutor, type StepExecutor } from "../src/runs/executor.ts";
import { createJobRunServices } from "../src/services.ts";
import { createServer, type ServerDeps } from "../src/server.ts";
import { resolveLocalOwner } from "../src/auth/local-owner.ts";
import { memoryUserStore, type UserStore } from "../src/auth/users.ts";

export const SECRET = "s".repeat(40);

/** Starts the lean (no login) server over memory stores unless stores are passed in. the local owner is resolved before it returns. */
export async function startTestServer(overrides: {
  instances?: Partial<ServerDeps["instances"]>;
  store?: InstanceStore;
  users?: UserStore;
  jobStore?: JobStore;
  runStore?: RunStore;
  executor?: StepExecutor;
  heartbeatMs?: number;
  defaultTimezone?: string;
} = {}) {
  const users = overrides.users ?? memoryUserStore();
  const store = overrides.store ?? memoryInstanceStore();
  const jobStore = overrides.jobStore ?? memoryJobStore();
  const runStore = overrides.runStore ?? memoryRunStore();
  const svc = createJobRunServices({
    instances: store, jobs: jobStore, runs: runStore, executor: overrides.executor ?? unwiredExecutor,
    owners: { isDeleting: async () => false },
    heartbeatMs: overrides.heartbeatMs, defaultTimezone: overrides.defaultTimezone ?? "UTC",
  });
  const owner = await resolveLocalOwner(users);
  const server = createServer({
    port: 0,
    staticDir: null,
    db: { ping: async () => true },
    owner,
    instances: { store, secretKey: SECRET, ...overrides.instances },
    jobs: svc.jobs,
    runs: svc.runs,
    dashboard: svc.dashboard,
    settings: svc.settings,
  });
  return {
    server, base: `http://127.0.0.1:${server.port}`, users, owner,
    adminId: owner.id,
    store, jobStore, runStore, manager: svc.manager, stop: () => server.stop(true),
  };
}

/** A small client for the lean server: no login and no CSRF token. */
export function client(base: string) {
  const call = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: extra,
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as Promise<Omit<Response, "json"> & { json(): Promise<any> }>;
  return { call };
}
