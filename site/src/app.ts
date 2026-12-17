import type {
    LiteratureDatabase,
    Paper,
    SearchMatch,
} from "./types.js";

const dataUrl = new URL("../../data/research_literature.json", import.meta.url).href;
const systemDarkMode = window.matchMedia("(prefers-color-scheme: dark)");

type SearchResult = {
    paper: Paper;
    matches: SearchMatch[];
};

type ThemeName = "nord" | "catppuccin" | "periwinkle";
type Appearance = "system" | "light" | "dark";
type FontName = "arial" | "atkinson" | "jetbrains-nerd";
type HighlightName = "periwinkle" | "blue" | "pink" | "matcha" | "aqua";

type DisplaySettings = {
    theme: ThemeName;
    appearance: Appearance;
    font: FontName;
    highlight: HighlightName;
};

function loadDisplaySettings(): DisplaySettings {
    const storedTheme = localStorage.getItem("theme");
    const storedAppearance = localStorage.getItem("appearance");
    const storedFont = localStorage.getItem("font");
    const storedHighlight = localStorage.getItem("highlight");

    const theme: ThemeName =
        storedTheme === "catppuccin" || storedTheme === "periwinkle"
            ? storedTheme
            : "nord";

    const highlight: HighlightName =
        storedHighlight === "blue-gray"
            ? "blue"
            : storedHighlight === "blue" ||
                storedHighlight === "pink" ||
                storedHighlight === "matcha" ||
                storedHighlight === "aqua"
              ? storedHighlight
              : "periwinkle";

    return {
        theme,
        appearance:
            storedAppearance === "light" || storedAppearance === "dark"
                ? storedAppearance
                : "system",
        font:
            storedFont === "atkinson" || storedFont === "jetbrains-nerd"
                ? storedFont
                : "arial",
        highlight,
    };
}

function saveDisplaySettings(settings: DisplaySettings): void {
    localStorage.setItem("theme", settings.theme);
    localStorage.setItem("appearance", settings.appearance);
    localStorage.setItem("font", settings.font);
    localStorage.setItem("highlight", settings.highlight);
}

function resolveAppearance(appearance: Appearance): "light" | "dark" {
    if (appearance === "system") {
        return systemDarkMode.matches ? "dark" : "light";
    }

    return appearance;
}

function applyDisplaySettings(settings: DisplaySettings): void {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.mode = resolveAppearance(settings.appearance);
    document.documentElement.dataset.font = settings.font;
    document.documentElement.dataset.highlight = settings.highlight;
}

async function loadPapers(): Promise<Paper[]> {
    const response = await fetch(dataUrl);

    if (!response.ok) {
        throw new Error(`could not load literature database: ${response.status}`);
    }

    const database: LiteratureDatabase = await response.json();
    return database.papers;
}

function searchPaper(paper: Paper, query: string): SearchMatch[] {
    const normalizedQuery = query.toLowerCase();

    const fields: Array<{
        field: SearchMatch["field"];
        values: string[];
    }> = [
        { field: "title", values: [paper.title] },
        { field: "author", values: paper.authors },
        { field: "venue", values: paper.venue ? [paper.venue] : [] },
        { field: "tag", values: paper.tags },
    ];

    return fields.flatMap(({ field, values }) =>
        values
            .filter((value) => value.toLowerCase().includes(normalizedQuery))
            .map((value) => ({ field, value })),
    );
}

function getSearchResults(papers: Paper[], query: string): SearchResult[] {
    if (!query) {
        return papers.map((paper) => ({ paper, matches: [] }));
    }

    return papers
        .map((paper) => ({
            paper,
            matches: searchPaper(paper, query),
        }))
        .filter(({ matches }) => matches.length > 0);
}

function highlightText(text: string, query: string): DocumentFragment {
    const fragment = document.createDocumentFragment();

    if (!query) {
        fragment.append(text);
        return fragment;
    }

    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();

    let start = 0;
    let matchIndex = lowerText.indexOf(lowerQuery);

    while (matchIndex !== -1) {
        fragment.append(text.slice(start, matchIndex));

        const mark = document.createElement("mark");
        mark.textContent = text.slice(matchIndex, matchIndex + query.length);
        fragment.append(mark);

        start = matchIndex + query.length;
        matchIndex = lowerText.indexOf(lowerQuery, start);
    }

    fragment.append(text.slice(start));
    return fragment;
}

function renderTitle(paper: Paper, query: string): HTMLHeadingElement {
    const title = document.createElement("h2");

    if (paper.urls.primary) {
        const link = document.createElement("a");
        link.href = paper.urls.primary;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.append(highlightText(paper.title, query));
        title.append(link);
    } else {
        title.append(highlightText(paper.title, query));
    }

    return title;
}

function renderMetadata(paper: Paper, query: string): HTMLElement {
    const metadata = document.createElement("p");
    metadata.className = "paper-metadata";

    let hasContent = false;

    const appendPart = (content: string | DocumentFragment): void => {
        if (hasContent) {
            metadata.append(" · ");
        }

        metadata.append(content);
        hasContent = true;
    };

    if (paper.year !== null) {
        appendPart(paper.year.toString());
    }

    if (paper.venue) {
        appendPart(highlightText(paper.venue, query));
    }

    if (paper.authors.length > 0) {
        appendPart(highlightText(paper.authors.join(", "), query));
    }

    return metadata;
}

function renderTags(paper: Paper, query: string): HTMLElement | null {
    if (paper.tags.length === 0) {
        return null;
    }

    const tags = document.createElement("p");
    tags.className = "paper-tags";
    tags.append("tags: ");

    paper.tags.forEach((tag, index) => {
        if (index > 0) {
            tags.append(" · ");
        }

        tags.append(highlightText(tag, query));
    });

    return tags;
}

function renderMatchReason(matches: SearchMatch[]): HTMLElement {
    const reason = document.createElement("p");
    reason.className = "search-reason";

    const fields = [...new Set(matches.map((match) => match.field))];
    const label = fields.length === 1 ? "match" : "matches";

    reason.textContent = `${label}: ${fields.join(", ")}`;
    return reason;
}

function renderPaper(
    paper: Paper,
    query: string,
    matches: SearchMatch[],
): HTMLElement {
    const article = document.createElement("article");
    article.className = "paper";

    article.append(
        renderTitle(paper, query),
        renderMetadata(paper, query),
    );

    const tags = renderTags(paper, query);
    if (tags) {
        article.append(tags);
    }

    if (query && matches.length > 0) {
        article.append(renderMatchReason(matches));
    }

    return article;
}

function renderPapers(
    searchResults: SearchResult[],
    results: HTMLElement,
    count: HTMLElement,
    query: string,
): void {
    results.replaceChildren(
        ...searchResults.map(({ paper, matches }) =>
            renderPaper(paper, query, matches),
        ),
    );

    const paperCount = searchResults.length;
    count.textContent = `${paperCount} paper${paperCount === 1 ? "" : "s"}`;
}

async function main(): Promise<void> {
    const searchInput = document.querySelector<HTMLInputElement>("#search");
    const results = document.querySelector<HTMLElement>("#results");
    const count = document.querySelector<HTMLElement>("#count");
    const settingsButton =
        document.querySelector<HTMLButtonElement>("#settings-button");
    const settingsPanel =
        document.querySelector<HTMLElement>("#settings-panel");
    const themeSelect =
        document.querySelector<HTMLSelectElement>("#theme-select");
    const appearanceSelect =
        document.querySelector<HTMLSelectElement>("#appearance-select");
    const fontSelect =
        document.querySelector<HTMLSelectElement>("#font-select");
    const highlightSelect =
        document.querySelector<HTMLSelectElement>("#highlight-select");
    const themeToggle =
        document.querySelector<HTMLButtonElement>("#theme-toggle");

    if (
        !searchInput ||
        !results ||
        !count ||
        !settingsButton ||
        !settingsPanel ||
        !themeSelect ||
        !appearanceSelect ||
        !fontSelect ||
        !highlightSelect ||
        !themeToggle
    ) {
        throw new Error("missing required page elements");
    }

    const settings = loadDisplaySettings();

    const updateDisplaySettings = (): void => {
        applyDisplaySettings(settings);

        themeSelect.value = settings.theme;
        appearanceSelect.value = settings.appearance;
        fontSelect.value = settings.font;
        highlightSelect.value = settings.highlight;

        const mode = resolveAppearance(settings.appearance);
        themeToggle.setAttribute(
            "aria-label",
            mode === "dark"
                ? "Switch to light mode"
                : "Switch to dark mode",
        );
    };

    updateDisplaySettings();

    const closeSettingsPanel = (): void => {
        settingsPanel.hidden = true;
        settingsButton.setAttribute("aria-expanded", "false");
    };

    settingsButton.addEventListener("click", () => {
        settingsPanel.hidden = !settingsPanel.hidden;
        settingsButton.setAttribute(
            "aria-expanded",
            String(!settingsPanel.hidden),
        );
    });

    document.addEventListener("click", (event) => {
        if (settingsPanel.hidden) {
            return;
        }

        const target = event.target;

        if (!(target instanceof Node)) {
            return;
        }

        const clickedSettings =
            settingsPanel.contains(target) ||
            settingsButton.contains(target);

        if (!clickedSettings) {
            closeSettingsPanel();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || settingsPanel.hidden) {
            return;
        }

        closeSettingsPanel();
        settingsButton.focus();
    });

    themeSelect.addEventListener("change", () => {
        settings.theme = themeSelect.value as ThemeName;
        saveDisplaySettings(settings);
        updateDisplaySettings();
    });

    appearanceSelect.addEventListener("change", () => {
        settings.appearance = appearanceSelect.value as Appearance;
        saveDisplaySettings(settings);
        updateDisplaySettings();
    });

    fontSelect.addEventListener("change", () => {
        settings.font = fontSelect.value as FontName;
        saveDisplaySettings(settings);
        updateDisplaySettings();
    });

    highlightSelect.addEventListener("change", () => {
        settings.highlight = highlightSelect.value as HighlightName;
        saveDisplaySettings(settings);
        updateDisplaySettings();
    });

    themeToggle.addEventListener("click", () => {
        const mode = resolveAppearance(settings.appearance);
        settings.appearance = mode === "dark" ? "light" : "dark";

        saveDisplaySettings(settings);
        updateDisplaySettings();
    });

    systemDarkMode.addEventListener("change", () => {
        if (settings.appearance === "system") {
            updateDisplaySettings();
        }
    });

    const papers = await loadPapers();
    renderPapers(getSearchResults(papers, ""), results, count, "");

    searchInput.addEventListener("input", () => {
        const query = searchInput.value.trim();
        const searchResults = getSearchResults(papers, query);

        renderPapers(searchResults, results, count, query);
    });
}

main().catch((error: unknown) => {
    console.error(error);
});
