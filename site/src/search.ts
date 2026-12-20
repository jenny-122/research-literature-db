import type { Paper, SearchMatch } from "./types.js";

export const searchFields = [
    { field: "title", values: (paper: Paper) => [paper.title] },
    { field: "author", values: (paper: Paper) => paper.authors },
    { field: "venue", values: (paper: Paper) => paper.venue ? [paper.venue] : [] },
    { field: "tag", values: (paper: Paper) => paper.tags },
] as const;

export type SearchResult = {
    paper: Paper;
    matches: SearchMatch[];
};

function searchPaper(paper: Paper, query: string): SearchMatch[] {
    const normalizedQuery = query.toLowerCase();

    return searchFields.flatMap(({ field, values }) =>
        values(paper)
            .filter((value) => value.toLowerCase().includes(normalizedQuery))
            .map((value) => ({ field, value })),
    );
}

export function getSearchResults(papers: Paper[], query: string): SearchResult[] {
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
