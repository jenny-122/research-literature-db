import "web-project-toolkit/appearance.css";
import "web-project-toolkit/layout.css";
import { mountAppearanceSettings, normalizeAppearanceSettings } from "web-project-toolkit/settings";
import "../styles.css";

import { mountAnalytics } from "./analytics-panel.js";
import { loadPapers } from "./data.js";
import { getSearchResults } from "./search.js";
import { renderPapers } from "./render.js";

const appearanceStorageKey = "research-literature-db:appearance";
const mobileSearchQuery = "(max-width: 640px)";
const desktopSearchPlaceholder = "Search: title, author, venue, tag, or project";

function migrateAppearanceSettings(): void {
    try {
        if (localStorage.getItem(appearanceStorageKey) !== null) {
            return;
        }

        const theme = localStorage.getItem("theme");
        const appearance = localStorage.getItem("appearance");
        const font = localStorage.getItem("font");
        const highlight = localStorage.getItem("highlight");

        if (
            theme === null &&
            appearance === null &&
            font === null &&
            highlight === null
        ) {
            return;
        }

        // old V3 preferences use separate storage keys
        localStorage.setItem(
            appearanceStorageKey,
            JSON.stringify(normalizeAppearanceSettings({
                theme,
                appearance,
                font,
                highlight: highlight === "blue-gray" ? "blue" : highlight,
            })),
        );
    } catch {
        // settings still work with toolkit defaults
    }
}

async function main(): Promise<void> {
    const appearanceHost =
        document.querySelector<HTMLElement>("#appearance-settings");
    const searchInput = document.querySelector<HTMLInputElement>("#search");
    const results = document.querySelector<HTMLElement>("#results");
    const count = document.querySelector<HTMLElement>("#count");
    const analytics = document.querySelector<HTMLDetailsElement>("#analytics");

    if (!appearanceHost || !searchInput || !results || !count || !analytics) {
        throw new Error("missing required page elements");
    }

    const mobileSearch = window.matchMedia(mobileSearchQuery);
    const updateSearchPlaceholder = (): void => {
        searchInput.placeholder = mobileSearch.matches ? "Search" : desktopSearchPlaceholder;
    };
    updateSearchPlaceholder();
    mobileSearch.addEventListener("change", updateSearchPlaceholder);

    migrateAppearanceSettings();
    mountAppearanceSettings(appearanceHost, {
        storageKey: appearanceStorageKey,
        showHighlight: true,
    });

    const papers = await loadPapers();
    renderPapers(getSearchResults(papers, ""), results, count, "");

    searchInput.addEventListener("input", () => {
        const query = searchInput.value.trim();
        const searchResults = getSearchResults(papers, query);

        renderPapers(searchResults, results, count, query);
    });

    mountAnalytics(analytics, papers);
}

main().catch((error: unknown) => {
    console.error(error);
});
