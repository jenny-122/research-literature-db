import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { getSearchResults, searchFields } from "../site/src/search.ts";

const { values: options } = parseArgs({
    options: {
        db: { type: "string", default: "data/papers.db" },
        copies: { type: "string", default: "1" },
        rounds: { type: "string", default: "30" },
    },
});
const copies = Number(options.copies);
const rounds = Number(options.rounds);
assert(Number.isSafeInteger(copies) && copies > 0);
assert(Number.isSafeInteger(rounds) && rounds > 0);

const papers = JSON.parse(readFileSync(new URL("../data/papers.json", import.meta.url), "utf8")).papers;
const source = new DatabaseSync(options.db, { readOnly: true });
const sourceRows = source.prepare(`
    SELECT p.position AS paper_position, p.id AS paper_id, 0 AS field_order,
           'title' AS field, 0 AS value_position, p.title AS value FROM papers p
    UNION ALL
    SELECT p.position, p.id, 1, 'author', a.position, a.author_name
        FROM papers p JOIN paper_authors a ON p.id = a.paper_id
    UNION ALL
    SELECT p.position, p.id, 2, 'venue', 0, p.venue
        FROM papers p WHERE p.venue IS NOT NULL AND p.venue != ''
    UNION ALL
    SELECT p.position, p.id, 3, 'tag', t.position, t.tag
        FROM papers p JOIN paper_tags t ON p.id = t.paper_id
    ORDER BY paper_position, field_order, value_position
`).all().map(row => ({ ...row }));
assert.deepEqual(source.prepare("SELECT id FROM papers ORDER BY position").all().map(row => row.id),
    papers.map(paper => paper.id));
source.close();

function rowsFor(papers) {
    return papers.flatMap((paper, paper_position) =>
        searchFields.flatMap(({ field, values }, field_order) =>
            values(paper).map((value, value_position) => ({
                paper_position, paper_id: paper.id, field_order, field, value_position, value,
            })),
        ),
    );
}

assert.deepEqual(sourceRows, rowsFor(papers));

function reference(papers, query) {
    return getSearchResults(papers, query).map(({ paper, matches }) => ({ id: paper.id, matches }));
}

function groupMatches(rows) {
    const results = new Map();
    for (const { paper_id, field, value } of rows) {
        if (!results.has(paper_id)) results.set(paper_id, { id: paper_id, matches: [] });
        results.get(paper_id).matches.push({ field, value });
    }
    return [...results.values()];
}

function createSearchIndex(papers, rows) {
    const db = new DatabaseSync(":memory:");
    const start = performance.now();
    db.exec(`CREATE TABLE search_values (
        paper_position INTEGER, paper_id TEXT, field_order INTEGER, field TEXT,
        value_position INTEGER, value TEXT, normalized TEXT
    )`);
    const insert = db.prepare("INSERT INTO search_values VALUES (?, ?, ?, ?, ?, ?, ?)");
    db.exec("BEGIN");
    for (const row of rows) {
        assert(row.value.isWellFormed() && !row.value.includes("\0"), "unsupported text in corpus");
        insert.run(row.paper_position, row.paper_id, row.field_order, row.field,
            row.value_position, row.value, row.value.toLowerCase());
    }
    db.exec("COMMIT");
    const bytes = () => db.prepare("PRAGMA page_count").get().page_count *
        db.prepare("PRAGMA page_size").get().page_size;
    const flatBytes = bytes();
    db.exec(`CREATE VIRTUAL TABLE trigrams USING fts5(normalized, tokenize='trigram case_sensitive 1');
        INSERT INTO trigrams(rowid, normalized) SELECT rowid, normalized FROM search_values;`);
    const trigramBytes = bytes() - flatBytes;
    const buildMs = performance.now() - start;
    db.exec(`CREATE VIRTUAL TABLE words USING fts5(normalized);
        INSERT INTO words(rowid, normalized) SELECT rowid, normalized FROM search_values;`);

    const order = "ORDER BY v.paper_position, v.field_order, v.value_position";
    const scan = db.prepare(`SELECT v.paper_id, v.field, v.value FROM search_values v
        WHERE instr(v.normalized, ?) > 0 ${order}`);
    const matchSql = table => `SELECT v.paper_id, v.field, v.value
        FROM ${table} JOIN search_values v ON v.rowid = ${table}.rowid
        WHERE ${table} MATCH ? AND instr(v.normalized, ?) > 0 ${order}`;
    const trigram = db.prepare(matchSql("trigrams"));
    const word = db.prepare(matchSql("words"));
    const empty = papers.map(paper => ({ id: paper.id, matches: [] }));

    function search(query, mode) {
        if (!query) return empty;
        const normalized = query.toLowerCase();
        if (!normalized.isWellFormed() || normalized.includes("\0")) return reference(papers, query);
        if (mode === "scan" || (mode === "trigram" && [...normalized].length < 3)) {
            return groupMatches(scan.all(normalized));
        }
        const phrase = '"' + normalized.replaceAll('"', '""') + '"';
        return groupMatches((mode === "word" ? word : trigram).all(phrase, normalized));
    }

    return { db, search, flatBytes, trigramBytes, buildMs,
        plan: db.prepare("EXPLAIN QUERY PLAN " + matchSql("trigrams")).all('"rubrics"', "rubrics") };
}

const benchmarkQueries = ["", "a", "IC", "triev", "rubrics", "ICA", "2026", "authorship",
    "clinical", "student model", "semantic", "representation", "not-found-123"];
const queries = new Set([...benchmarkQueries, "%", "_", '"', "*", "-", "😀", " ", "  ",
    "  rubrics", "rubrics  ", "fast-ica", "NLP", "research-area-only", "\0", "\ud800"]);
for (const { value } of sourceRows) {
    const chars = [...value];
    queries.add(chars.slice(0, 3).join(""));
    queries.add(chars.slice(Math.floor(chars.length / 2), Math.floor(chars.length / 2) + 4).join(""));
    if (chars.some(char => char.codePointAt(0) > 127)) {
        const index = chars.findIndex(char => char.codePointAt(0) > 127);
        queries.add(chars.slice(Math.max(0, index - 1), index + 2).join(""));
    }
}
function verify(index, papers, queries) {
    let wordMismatches = 0;
    let wordErrors = 0;
    for (const query of queries) {
        const expected = reference(papers, query);
        assert.deepEqual(index.search(query, "scan"), expected, `scan: ${JSON.stringify(query)}`);
        assert.deepEqual(index.search(query, "trigram"), expected, `trigram: ${JSON.stringify(query)}`);
        try {
            if (!isDeepStrictEqual(index.search(query, "word"), expected)) wordMismatches++;
        } catch { wordErrors++; }
    }
    return { wordMismatches, wordErrors };
}

const fixtures = [{ id: "unicode", title: 'CAFÉ İ ΟΣ A\u030A "quoted" %_ 😀😀😀',
    authors: ["Zoë", "Straße"], venue: null, tags: ["fast-ica", "a b", "a-b"] }];
const fixtureIndex = createSearchIndex(fixtures, rowsFor(fixtures));
const fixtureQueries = ["CAFÉ", "café", "cafe", "İ", "i\u0307", "ΟΣ", "ος", "A\u030A",
    '"quoted"', "%_", "😀😀", "😀😀😀", "zoë", "straß", "fast-ica", "a b", "a-b"];
verify(fixtureIndex, fixtures, fixtureQueries);
fixtureIndex.db.close();

const index = createSearchIndex(papers, sourceRows);
const { wordMismatches, wordErrors } = verify(index, papers, queries);
console.log(`parity: scan and trigram passed ${queries.size} real-data queries and ${fixtureQueries.length} fixture queries`);
console.log(`default word FTS + literal filter: ${wordMismatches}/${queries.size} mismatches, ${wordErrors} errors`);
console.log("trigram query plan:", index.plan.map(row => row.detail).join("; "));

let benchmarkPapers = papers;
let benchmarkIndex = index;
if (copies > 1) {
    benchmarkPapers = Array.from({ length: copies }, (_, i) =>
        papers.map(paper => ({ ...paper, id: `${paper.id}:${i}` }))).flat();
    benchmarkIndex = createSearchIndex(benchmarkPapers, rowsFor(benchmarkPapers));
    verify(benchmarkIndex, benchmarkPapers, benchmarkQueries);
}

function measure(fn) {
    for (const query of benchmarkQueries) fn(query);
    const samples = [];
    const indexedSamples = [];
    for (let round = 0; round < rounds; round++) {
        for (const query of benchmarkQueries) {
            const start = performance.now();
            fn(query);
            const elapsed = performance.now() - start;
            samples.push(elapsed);
            if ([...query].length >= 3) indexedSamples.push(elapsed);
        }
    }
    const stats = values => {
        values.sort((a, b) => a - b);
        return { median_ms: values[Math.floor(values.length / 2)].toFixed(3),
            p95_ms: values[Math.floor(values.length * .95)].toFixed(3) };
    };
    return { mixed: stats(samples), queries_at_least_three_chars: stats(indexedSamples) };
}

console.log(JSON.stringify({
    node: process.version,
    sqlite: benchmarkIndex.db.prepare("SELECT sqlite_version() AS version").get().version,
    papers: benchmarkPapers.length, copies, rounds, queries: benchmarkQueries.length,
    flat_bytes: benchmarkIndex.flatBytes, trigram_bytes: benchmarkIndex.trigramBytes,
    build_ms: benchmarkIndex.buildMs.toFixed(1),
    javascript: measure(query => reference(benchmarkPapers, query)),
    sqlite_scan: measure(query => benchmarkIndex.search(query, "scan")),
    sqlite_trigram: measure(query => benchmarkIndex.search(query, "trigram")),
}, null, 2));
if (benchmarkIndex !== index) benchmarkIndex.db.close();
index.db.close();
