import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { byText, render, settle, useDom } from "../test/dom.ts";

useDom();

// Each screen is replaced by a stub that renders only its name, so these tests cover the shell: the top bar and routing.
// (The screens that embed Svelte Flow canvases cannot be laid out in a test DOM anyway.)
// Svelte components are plain functions of (anchor, props), so a wrapper can hand a fixed name to the real Stub component.
// Settings is not stubbed; it is recognised by its heading (see `screen`) and loads the retention setting from the fake backend.
for (const name of ["Dashboard", "Jobs", "Run", "History"]) {
  mock.module(`./${name}.svelte`, async () => {
    const Stub = (await import("../test/Stub.svelte")).default as unknown as (anchor: Node, props: object) => void;
    return { default: ($$anchor: Node) => Stub($$anchor, { name }) };
  });
}

type Reply = { status?: number; body: unknown };
let replies: Record<string, Reply> = {};
const realFetch = globalThis.fetch;

function backend(opts: { health?: Reply } = {}) {
  requested = [];
  replies = {
    "/api/health": opts.health ?? { body: { status: "ok", database: true, version: "9.9.9" } },
    "/api/settings/retention": { body: { days: 90 } },
  };
}
let requested: string[] = [];

beforeEach(() => {
  globalThis.fetch = (async (input: string | URL | Request) => {
    requested.push(String(input));
    const r = replies[String(input)];
    if (!r) throw new Error(`unexpected fetch ${String(input)}`);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

async function mountApp() {
  const App = (await import("./App.svelte")).default;
  const root = render(App, {});
  await settle();
  return { root };
}

const navLabels = (root: HTMLElement) => [...root.querySelectorAll("nav[aria-label=Main] button")].map((b) => b.textContent!.trim());
const current = (root: HTMLElement) => root.querySelector("nav[aria-label=Main] [aria-current=page]")?.textContent?.trim();
const HEADINGS: Record<string, string> = { Settings: "Settings" };
const screen = (root: HTMLElement) => {
  const stub = root.querySelector("[data-screen]")?.getAttribute("data-screen");
  if (stub) return stub;
  const h1 = root.querySelector("main h1, h1.h3, h1.h4")?.textContent?.trim();
  return h1 ? HEADINGS[h1] : undefined;
};

describe("App shell", () => {
  test("renders five tabs on a top bar and starts on the dashboard without any session calls", async () => {
    backend();
    const { root } = await mountApp();
    expect(navLabels(root)).toEqual(["Dashboard", "Run", "Jobs", "History", "Settings"]);
    expect(root.querySelector("header nav[aria-label=Main]")).toBeTruthy();
    expect(current(root)).toBe("Dashboard");
    expect(screen(root)).toBe("Dashboard");
    expect(root.textContent).toContain("Backend and database OK · v9.9.9");
    expect(root.textContent).not.toContain("Log out");
    expect(requested.filter((u) => u.includes("/api/auth") || u.includes("/api/setup") || u.includes("/api/users"))).toEqual([]);
  });

  test("clicking a tab switches the screen and the current marker", async () => {
    backend();
    const { root } = await mountApp();
    for (const label of ["Jobs", "History", "Settings", "Run"]) {
      byText(root, "nav[aria-label=Main] button", label).click();
      await settle();
      expect(current(root)).toBe(label);
      expect(screen(root)).toBe(label);
    }
  });

  test("settings shows the retention form directly and no password form", async () => {
    backend();
    const { root } = await mountApp();
    byText(root, "nav[aria-label=Main] button", "Settings").click();
    await settle();
    expect(root.textContent).toContain("Retention (days)");
    expect(root.textContent).not.toContain("Change password");
  });

  test("a failing backend shows an unreachable badge", async () => {
    backend({ health: { status: 500, body: {} } });
    const down = await mountApp();
    expect(down.root.textContent).toContain("Backend unreachable");
  });

  test("a degraded database is flagged", async () => {
    backend({ health: { status: 503, body: { status: "degraded", database: false, version: "9.9.9" } } });
    const { root } = await mountApp();
    expect(root.textContent).toContain("Database unreachable · v9.9.9");
  });
});
