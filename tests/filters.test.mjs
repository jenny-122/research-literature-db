import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyFilters, filterPapers, getFilterOptions } from "../site/src/filters.ts";
import { getSearchResults } from "../site/src/search.ts";

const papers = [
    { id: "a", title: "Graph representations", authors: [], venue: null, year: 2026, tags: ["graph", "retrieval"], research_areas: ["nlp"] },
    { id: "b", title: "Graph retrieval", authors: [], venue: null, year: 2025, tags: ["graph"], research_areas: ["nlp", "representation-learning"] },
    { id: "c", title: "Graph-like features", authors: [], venue: null, year: null, tags: ["graphs"], research_areas: [] },
    { id: "d", title: "Missing tags", authors: [], venue: null, year: 2026, tags: [], research_areas: ["nlp"] },
];
const ids = filters => filterPapers(papers, { ...emptyFilters(), ...filters }).map(paper => paper.id);

test("filter options come from actual metadata in stable order", () => {
    assert.deepEqual(getFilterOptions(papers), {
        areas: ["nlp", "representation-learning"], years: [2026, 2025], tags: ["graph", "graphs", "retrieval"],
    });
});

test("empty filters retain all records in original order", () => {
    assert.deepEqual(ids({}), ["a", "b", "c", "d"]);
});

test("tags are exact and support all or any semantics", () => {
    assert.deepEqual(ids({ tags: ["graph"] }), ["a", "b"]);
    assert.deepEqual(ids({ tags: ["graph", "retrieval"] }), ["a"]);
    assert.deepEqual(ids({ tags: ["graphs", "retrieval"], tagMatch: "any" }), ["a", "c"]);
});

test("facets combine by AND and can find untagged records", () => {
    assert.deepEqual(ids({ area: "nlp", year: "2026", tags: ["graph"] }), ["a"]);
    assert.deepEqual(ids({ area: "nlp", missingTags: true }), ["d"]);
    assert.deepEqual(ids({ missingTags: true, tags: ["graph"] }), []);
});

test("filtered records retain existing search behavior", () => {
    const filtered = filterPapers(papers, { ...emptyFilters(), area: "nlp" });
    assert.deepEqual(getSearchResults(filtered, "triev").map(({ paper }) => paper.id), ["a", "b"]);
});
