<script lang="ts">
  import { onMount } from "svelte";
  import ThemeSelect from "./ThemeSelect.svelte";
  import { getHealth, type Health } from "./lib/api.ts";
  import Dashboard from "./Dashboard.svelte";
  import Jobs from "./Jobs.svelte";
  import Run from "./Run.svelte";
  import Settings from "./Settings.svelte";
  import History from "./History.svelte";
  import { formFromRun, type Run as RunRecord, type RunForm } from "./lib/runs.ts";

  // The screens from SPEC.md, "User interface". Dashboard is built by its own component.
  const screens = [
    { id: "dashboard", label: "Dashboard", enabled: true },
    { id: "run", label: "Run", enabled: true },
    { id: "jobs", label: "Jobs", enabled: true },
    { id: "history", label: "History", enabled: true },
    { id: "settings", label: "Settings", enabled: true },
  ] as const;

  let current = $state<(typeof screens)[number]["id"]>("dashboard");
  let health = $state<Health | null>(null);
  // Held here so leaving the Run or History screen and coming back keeps the run on screen (the run itself never depends on the page).
  let activeRunId = $state<string | null>(null);
  let historyRunId = $state<string | null>(null);
  // Set by the dashboard map's "Open job"; the Jobs screen opens that job's editor and clears it.
  let openJobId = $state<string | null>(null);
  let prefill = $state<RunForm | null>(null);
  function runRealFromHistory(run: RunRecord) {
    prefill = formFromRun(run);
    activeRunId = null;
    current = "run";
  }
  let healthError = $state<string | null>(null);

  onMount(async () => {
    try {
      health = await getHealth();
    } catch (err) {
      healthError = err instanceof Error ? err.message : String(err);
    }
  });
</script>

<div class="grid min-h-screen grid-rows-[auto_1fr]">
  <header class="flex flex-wrap items-center gap-x-6 gap-y-2 bg-surface-50-950 border-b border-surface-200-800 px-6 py-3">
    <div class="flex items-center gap-3">
      <img src="/favicon.svg" alt="" class="size-7" />
      <span class="text-lg font-semibold">Immich Sync</span>
    </div>
    <!-- Tabs sit beside the logo; on narrow windows they drop to their own row. -->
    <nav aria-label="Main" class="order-last flex w-full flex-wrap gap-1 md:order-none md:w-auto">
      {#each screens as s (s.id)}
        <button
          type="button"
          class="btn btn-sm whitespace-nowrap {current === s.id ? 'preset-tonal-primary font-semibold' : 'hover:preset-tonal-surface'}"
          aria-current={current === s.id ? "page" : undefined}
          disabled={!s.enabled}
          onclick={() => {
            if (s.id !== "run") prefill = null;
            current = s.id;
          }}
        >
          {s.label}{s.enabled ? "" : " (coming soon)"}
        </button>
      {/each}
    </nav>
    <div class="ml-auto flex flex-wrap items-center gap-3">
      {#if health}
        <span class="badge {health.database ? 'preset-tonal-success' : 'preset-tonal-error'}">
          {health.database ? "Backend and database OK" : "Database unreachable"} · v{health.version}
        </span>
      {:else if healthError}
        <span class="badge preset-tonal-error">Backend unreachable</span>
      {:else}
        <span class="badge preset-tonal-surface">Checking backend…</span>
      {/if}
      <ThemeSelect />
    </div>
  </header>

  <main class="space-y-4 p-6">
    {#if current === "settings"}
      <Settings />
    {:else if current === "run"}
      <Run bind:activeRunId {prefill} />
    {:else if current === "history"}
      <History bind:openId={historyRunId} onrunreal={runRealFromHistory} />
    {:else if current === "jobs"}
      <Jobs bind:openJobId onrun={(id) => { activeRunId = id; prefill = null; current = "run"; }} />
    {:else}
      <Dashboard onopenrun={(id) => { historyRunId = id; current = "history"; }} onopenjob={(id) => { openJobId = id; current = "jobs"; }} />
    {/if}
  </main>
</div>
