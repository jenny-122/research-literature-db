import type { Paper } from "./types.js";

const loadingOptions = [
    { value: "preload", label: "Preload" },
    { value: "on-demand", label: "On demand" },
] as const;

type LoadingMode = (typeof loadingOptions)[number]["value"];
const defaultMode: LoadingMode = "preload";
const storageKey = "research-literature-db:analytics-loading";

function loadMode(): LoadingMode {
    try {
        const saved = localStorage.getItem(storageKey);
        return loadingOptions.find(option => option.value === saved)?.value ?? defaultMode;
    } catch {
        return defaultMode;
    }
}

function renderTable(table: HTMLTableElement, rows: readonly (readonly (string | number)[])[]): void {
    const body = table.tBodies[0];
    body.replaceChildren(...rows.map(values => {
        const row = document.createElement("tr");
        for (const value of values) row.insertCell().textContent = String(value);
        return row;
    }));
}

export function mountAnalytics(panel: HTMLDetailsElement, papers: Paper[]): { destroy: () => void } {
    const select = panel.querySelector<HTMLSelectElement>("[data-analytics-loading]")!;
    const status = panel.querySelector<HTMLElement>("[role=status]")!;
    const retry = panel.querySelector<HTMLButtonElement>("[data-analytics-retry]")!;
    const results = panel.querySelector<HTMLElement>("[data-analytics-results]")!;
    const years = panel.querySelector<HTMLTableElement>("[data-analytics-years]")!;
    const pairs = panel.querySelector<HTMLTableElement>("[data-analytics-pairs]")!;

    select.replaceChildren(...loadingOptions.map(({ value, label }) => new Option(label, value)));
    select.value = loadMode();
    status.textContent = "DuckDB is not loaded.";
    results.hidden = true;
    retry.hidden = true;

    const listeners = new AbortController();
    const { signal } = listeners;
    let pending: Promise<void> | undefined;
    let close: (() => Promise<void>) | undefined;

    const destroy = () => {
        listeners.abort();
        if (close) void close().catch(console.error);
        close = undefined;
    };

    const load = async () => {
        if (signal.aborted || pending) return pending;
        retry.hidden = true;
        status.textContent = "Loading DuckDB…";
        pending = (async () => {
            const { openAnalytics, summarizeAnalytics } = await import("./analytics.js");
            const analytics = await openAnalytics(papers);
            try {
                const summary = await summarizeAnalytics(analytics.connection);
                if (signal.aborted) {
                    await analytics.close();
                    return;
                }
                close = analytics.close;
                renderTable(years, summary.years);
                renderTable(pairs, summary.pairs);
                results.hidden = false;
                status.textContent = "DuckDB ready.";
            } catch (error) {
                close = undefined;
                await analytics.close();
                throw error;
            }
        })().catch(error => {
            if (signal.aborted) return;
            console.error("could not load analytics", error);
            status.textContent = "Could not load DuckDB. Search is still available. Reload if retry fails.";
            retry.hidden = false;
            pending = undefined;
        });
        return pending;
    };

    select.addEventListener("change", () => {
        try { localStorage.setItem(storageKey, select.value); }
        catch { /* preference still applies to this visit */ }
        if (select.value === "preload" || panel.open) void load();
    }, { signal });
    panel.addEventListener("toggle", () => {
        if (panel.open) void load();
    }, { signal });
    retry.addEventListener("click", () => void load(), { signal });
    window.addEventListener("pagehide", event => {
        if (!event.persisted) destroy();
    }, { signal });

    if (select.value === "preload" || panel.open) void load();
    return { destroy };
}
