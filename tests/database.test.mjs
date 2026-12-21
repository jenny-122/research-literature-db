import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { openReadOnlyDatabase, readPapers } from "../site/src/database.ts";
import { getSearchResults } from "../site/src/search.ts";

const source = JSON.parse(readFileSync(new URL("../data/papers.json", import.meta.url), "utf8"));

test("SQLite reconstructs every paper and preserves search results", async () => {
    const directory = mkdtempSync(join(tmpdir(), "literature-test-"));
    try {
        const path = join(directory, "papers.db");
        execFileSync("python3", ["scripts/migrate.py", "--output", path]);
        const SQL = await initSqlJs();
        const database = openReadOnlyDatabase(SQL, readFileSync(path));
        try {
            const papers = readPapers(database);
            assert.equal(papers.length, source.papers.length);
            papers.forEach((paper, index) => assert.deepEqual(paper, source.papers[index], paper.id));
            for (const query of ["", "a", "IC", "triev", "rubrics", "ICA", "2026", "authorship", "clinical", "not-found-123"]) {
                assert.deepEqual(getSearchResults(papers, query), getSearchResults(source.papers, query));
            }
            assert.throws(() => database.run("DELETE FROM papers"), /readonly/);
        } finally {
            database.close();
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
