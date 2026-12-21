import { test } from "node:test";
import assert from "node:assert/strict";
import { getSearchResults } from "../site/src/search.ts";

const papers = [
    {
        id: "first",
        title: "Graph representations",
        authors: ["Graph Author", "Other Author"],
        venue: "Graph Workshop",
        tags: ["graph", "retrieval"],
        research_areas: ["research-area-only"],
    },
    {
        id: "second",
        title: "Retrieval",
        authors: [],
        venue: null,
        tags: [],
        research_areas: [],
    },
];

test("empty search preserves paper order and has no match reasons", () => {
    assert.deepEqual(getSearchResults(papers, ""), papers.map(paper => ({ paper, matches: [] })));
});

test("search is case insensitive and field order stays stable", () => {
    assert.deepEqual(getSearchResults(papers, "GRAPH"), [{
        paper: papers[0],
        matches: [
            { field: "title", value: "Graph representations" },
            { field: "author", value: "Graph Author" },
            { field: "venue", value: "Graph Workshop" },
            { field: "tag", value: "graph" },
        ],
    }]);
});

test("matches are substrings and keep their original values", () => {
    assert.deepEqual(getSearchResults(papers, "triev").map(({ paper, matches }) => [paper.id, matches]), [
        ["first", [{ field: "tag", value: "retrieval" }]],
        ["second", [{ field: "title", value: "Retrieval" }]],
    ]);
});

test("no matches and research-area-only fields preserve current behavior", () => {
    assert.deepEqual(getSearchResults(papers, "missing"), []);
    assert.deepEqual(getSearchResults(papers, "research-area-only"), []);
});
