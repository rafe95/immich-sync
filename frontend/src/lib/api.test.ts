import { expect, test } from "bun:test";
import { ApiError, createApiClient } from "./api.ts";

type Call = { url: string; init: RequestInit };
function fake(responses: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const hdr = (c: Call, k: string) => (c.init.headers as Record<string, string>)[k];

test("requests send no csrf token and use same-origin credentials", async () => {
  const { f, calls } = fake([
    { status: 200, body: { instances: [] } },
    { status: 200, body: { deleted: true } },
  ]);
  const api = createApiClient({ fetch: f });
  await api.listInstances();
  await api.deleteInstance("id1");
  expect(calls.map((c) => c.init.method)).toEqual(["GET", "DELETE"]);
  expect(calls.every((c) => hdr(c, "x-csrf-token") === undefined)).toBe(true);
  expect(calls.every((c) => c.init.credentials === "same-origin")).toBe(true);
});

test("a 401 is just an ApiError", async () => {
  const { f } = fake([{ status: 401, body: { message: "nope" } }]);
  const err = await createApiClient({ fetch: f }).listInstances().catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err.status).toBe(401);
});

test("error responses surface message and validation problems", async () => {
  const { f } = fake([{ status: 400, body: { message: "Invalid instance.", problems: ["bad url"] } }]);
  const err = await createApiClient({ fetch: f }).createInstance({}).catch((e) => e);
  expect(err.message).toBe("Invalid instance.");
  expect(err.problems).toEqual(["bad url"]);
});
