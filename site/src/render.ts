import type { Paper, SearchMatch } from "./types.js";
import type { SearchResult } from "./search.js";

const metadataSeparator = " · ";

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
            metadata.append(metadataSeparator);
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

function renderTags(paper: Paper, query: string, selectedTags?: readonly string[]): HTMLElement | null {
    if (paper.tags.length === 0) {
        return null;
    }

    const tags = document.createElement("p");
    tags.className = "paper-tags";
    tags.append("tags: ");

    paper.tags.forEach((tag, index) => {
        if (index > 0) {
            tags.append(metadataSeparator);
        }

        if (selectedTags === undefined) {
            tags.append(highlightText(tag, query));
        } else {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "paper-tag";
            button.dataset.paperTag = tag;
            button.setAttribute("aria-pressed", String(selectedTags.includes(tag)));
            button.append(highlightText(tag, query));
            tags.append(button);
        }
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
    selectedTags?: readonly string[],
): HTMLElement {
    const article = document.createElement("article");
    article.className = "paper";
    article.dataset.paperId = paper.id;

    article.append(
        renderTitle(paper, query),
        renderMetadata(paper, query),
    );

    const tags = renderTags(paper, query, selectedTags);
    if (tags) {
        article.append(tags);
    }

    if (query && matches.length > 0) {
        article.append(renderMatchReason(matches));
    }

    return article;
}

export function renderPapers(
    searchResults: SearchResult[],
    results: HTMLElement,
    count: HTMLElement,
    query: string,
    selectedTags?: readonly string[],
): void {
    results.replaceChildren(
        ...searchResults.map(({ paper, matches }) =>
            renderPaper(paper, query, matches, selectedTags),
        ),
    );

    const paperCount = searchResults.length;
    count.textContent = `${paperCount} paper${paperCount === 1 ? "" : "s"}`;
}
