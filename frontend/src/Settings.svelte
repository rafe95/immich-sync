<script lang="ts">
  import { onMount } from "svelte";
  import ThemeSelect from "./ThemeSelect.svelte";
  import { api } from "./lib/client.ts";
  import { MAX_RETENTION_DAYS, MIN_RETENTION_DAYS, parseRetentionDays } from "./lib/settings.ts";

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  let retentionText = $state("");
  let retentionLoaded = $state(false);
  let retentionError = $state<string | null>(null);
  let retentionNotice = $state<{ kind: "error" | "ok"; text: string } | null>(null);
  let retentionBusy = $state(false);

  async function loadRetention() {
    try {
      retentionText = String(await api.getRetention());
      retentionLoaded = true;
      retentionError = null;
    } catch (err) {
      retentionError = msg(err);
    }
  }
  onMount(() => {
    loadRetention();
  });

  async function saveRetention(e: SubmitEvent) {
    e.preventDefault();
    retentionNotice = null;
    const parsed = parseRetentionDays(retentionText);
    if ("error" in parsed) {
      retentionNotice = { kind: "error", text: parsed.error };
      return;
    }
    retentionBusy = true;
    try {
      const days = await api.putRetention(parsed.days);
      retentionText = String(days);
      retentionNotice = { kind: "ok", text: `Run history is kept for ${days} days.` };
    } catch (err) {
      retentionNotice = { kind: "error", text: msg(err) };
    } finally {
      retentionBusy = false;
    }
  }
</script>

<div class="space-y-4">
  <h1 class="h3">Settings</h1>

  <div class="flex flex-wrap items-start gap-4">
    <div class="flex min-w-[min(100%,22rem)] flex-1 flex-col gap-4">
        <section class="card preset-outlined-surface-200-800 bg-surface-50-950 space-y-3 rounded-2xl p-5" aria-labelledby="ret-title">
          <div>
            <h2 id="ret-title" class="h5">Run history</h2>
          </div>
          {#if retentionError}
            <p class="text-error-500" role="alert">Could not load the setting: {retentionError}</p>
            <button class="btn preset-tonal-surface" type="button" onclick={loadRetention}>Retry</button>
          {:else if !retentionLoaded}
            <p role="status">Loading…</p>
          {:else}
            <form class="space-y-3" onsubmit={saveRetention} novalidate>
              <label class="label">
                <span class="label-text font-semibold">Retention (days)</span>
                <input class="input w-40" type="text" inputmode="numeric" autocomplete="off" required aria-describedby="ret-hint" bind:value={retentionText} />
                <span id="ret-hint" class="text-xs opacity-70">Finished runs and their logs older than this are deleted ({MIN_RETENTION_DAYS} to {MAX_RETENTION_DAYS}).</span>
              </label>
              {#if retentionNotice}
                <p class="rounded-lg px-3 py-2 text-sm {retentionNotice.kind === 'error' ? 'preset-tonal-error' : 'preset-tonal-success'}" role={retentionNotice.kind === "error" ? "alert" : "status"}>{retentionNotice.text}</p>
              {/if}
              <button class="btn preset-filled-primary-500 font-semibold" type="submit" disabled={retentionBusy}>{retentionBusy ? "Saving…" : "Save"}</button>
            </form>
          {/if}
        </section>
      <section class="card preset-outlined-surface-200-800 bg-surface-50-950 space-y-3 rounded-2xl p-5" aria-labelledby="appearance-title">
        <div>
          <h2 id="appearance-title" class="h5">Appearance</h2>
          <p class="text-xs opacity-70">Stored in this browser only.</p>
        </div>
        <div class="space-y-1.5">
          <span class="text-sm font-semibold">Colour theme</span>
          <ThemeSelect />
          <p class="text-xs opacity-70">System follows your operating system setting.</p>
        </div>
      </section>
    </div>
  </div>
</div>
