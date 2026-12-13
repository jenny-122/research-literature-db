import type { LiteratureDatabase, Paper } from "./types.js";

const dataUrl = "../data/research_literature.json";

async function loadPapers(): Promise<Paper[]> {
    const response = await fetch(dataUrl);

    if (!response.ok) {
        throw new Error(`could not load literature database: ${response.status}`);
    }

    const database: LiteratureDatabase = await response.json();
    return database.papers;
}

function matchesSearch(paper: Paper, query: string): boolean {
    const text = [
        paper.title,
        ...paper.authors,
        paper.venue ?? "",
        ...paper.tags,
        ...paper.related_projects,
    ]
        .join(" ")
        .toLowerCase();

    return text.includes(query.toLowerCase());
}

function renderPaper(paper: Paper): HTMLElement {
    const article = document.createElement("article");
    article.className = "paper";

    const title = document.createElement("h2");
    title.textContent = paper.title;

    const metadata = document.createElement("p");
    metadata.className = "paper-metadata";
    metadata.textContent = [
        paper.authors.join(", "),
        paper.year,
        paper.venue,
    ]
        .filter(Boolean)
        .join(" · ");

    article.append(title, metadata);
    return article;
}

function renderPapers(
    papers: Paper[],
    results: HTMLElement,
    count: HTMLElement,
): void {
    results.replaceChildren(...papers.map(renderPaper));
    count.textContent = `${papers.length} paper${papers.length === 1 ? "" : "s"}`;
}

async function main(): Promise<void> {
    const searchInput = document.querySelector<HTMLInputElement>("#search");
    const results = document.querySelector<HTMLElement>("#results");
    const count = document.querySelector<HTMLElement>("#count");

    if (!searchInput || !results || !count) {
        throw new Error("missing required page elements");
    }

    const papers = await loadPapers();
    renderPapers(papers, results, count);

    searchInput.addEventListener("input", () => {
        const query = searchInput.value.trim();
        const filtered = query
            ? papers.filter((paper) => matchesSearch(paper, query))
            : papers;

        renderPapers(filtered, results, count);
    });
}

main().catch((error: unknown) => {
    console.error(error);
});
