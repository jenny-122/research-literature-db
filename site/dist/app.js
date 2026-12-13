const dataUrl = "../data/research_literature.json";
async function loadPapers() {
    const response = await fetch(dataUrl);
    if (!response.ok) {
        throw new Error(`could not load literature database: ${response.status}`);
    }
    const database = await response.json();
    return database.papers;
}
function matchesSearch(paper, query) {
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
function renderPaper(paper) {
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
function renderPapers(papers, results, count) {
    results.replaceChildren(...papers.map(renderPaper));
    count.textContent = `${papers.length} paper${papers.length === 1 ? "" : "s"}`;
}
async function main() {
    const searchInput = document.querySelector("#search");
    const results = document.querySelector("#results");
    const count = document.querySelector("#count");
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
main().catch((error) => {
    console.error(error);
});
export {};
