import type { Paper } from "./types.js";

export type PaperFilters = {
    area: string;
    year: string;
    tags: string[];
    tagMatch: "all" | "any";
    missingTags: boolean;
};

export function emptyFilters(): PaperFilters {
    return { area: "", year: "", tags: [], tagMatch: "all", missingTags: false };
}

export function getFilterOptions(papers: Paper[]) {
    return {
        areas: [...new Set(papers.flatMap(paper => paper.research_areas))].sort(),
        years: [...new Set(papers.flatMap(paper => paper.year === null ? [] : [paper.year]))].sort((a, b) => b - a),
        tags: [...new Set(papers.flatMap(paper => paper.tags))].sort(),
    };
}

export function filterPapers(papers: Paper[], filters: PaperFilters): Paper[] {
    return papers.filter(paper => {
        if (filters.area && !paper.research_areas.includes(filters.area)) return false;
        if (filters.year && String(paper.year) !== filters.year) return false;
        if (filters.missingTags && paper.tags.length) return false;
        if (!filters.tags.length) return true;
        const matches = (tag: string) => paper.tags.includes(tag);
        return filters.tagMatch === "all" ? filters.tags.every(matches) : filters.tags.some(matches);
    });
}
