import "web-project-toolkit/appearance.css";
import "web-project-toolkit/layout.css";
import { mountAppearanceSettings } from "web-project-toolkit/settings";
import "../styles.css";

import type {
    LiteratureDatabase,
    Paper,
    SearchMatch,
} from "./types.js";

const dataUrl = new URL("../../data/research_literature.json", import.meta.url).href;
const appearanceStorageKey = "research-literature-db:appearance";

type SearchResult = {
    paper: Paper;
    matches: SearchMatch[];
};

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
            JSON.stringify({
                theme:
                    theme === "nord" || theme === "catppuccin" || theme === "periwinkle"
                        ? theme
                        : "periwinkle",
                appearance:
                    appearance === "light" || appearance === "dark"
                        ? appearance
                        : "system",
                font:
                    font === "atkinson" || font === "jetbrains-nerd"
                        ? font
                        : "arial",
                highlight:
                    highlight === "blue-gray"
                        ? "blue"
                        : highlight === "blue" ||
                            highlight === "pink" ||
                            highlight === "matcha" ||
                            highlight === "aqua"
                          ? highlight
                          : "periwinkle",
            }),
        );
    } catch {
        // settings still work with toolkit defaults
    }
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
    const appearanceHost =
        document.querySelector<HTMLElement>("#appearance-settings");
    const searchInput = document.querySelector<HTMLInputElement>("#search");
    const results = document.querySelector<HTMLElement>("#results");
    const count = document.querySelector<HTMLElement>("#count");

    if (!appearanceHost || !searchInput || !results || !count) {
        throw new Error("missing required page elements");
    }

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
}

main().catch((error: unknown) => {
    console.error(error);
});
