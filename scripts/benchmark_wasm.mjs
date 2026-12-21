import { getSearchResults } from "./search.js";
import { readPapers } from "./database.js";

const queries = ["", "a", "IC", "triev", "rubrics", "ICA", "2026", "authorship", "clinical", "not-found-123"];
const searchSQL = `
WITH search_values AS (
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
)
SELECT paper_id, field, value FROM search_values
WHERE instr(js_lower(value), ?) > 0
ORDER BY paper_position, field_order, value_position
`;

const elapsed = start => performance.now() - start;
async function timed(fn) {
    const start = performance.now();
    return { value: await fn(), ms: elapsed(start) };
}
async function load(url, binary) {
    const response = await fetch(url);
    if (!response.ok) throw Error(`${url}: ${response.status}`);
    return binary ? new Uint8Array(await response.arrayBuffer()) : await response.json();
}
function projection(papers, query) {
    return getSearchResults(papers, query).map(({ paper, matches }) => ({ id: paper.id, matches }));
}
function groups(rows) {
    const result = new Map();
    for (const { paper_id, field, value } of rows) {
        if (!result.has(paper_id)) result.set(paper_id, { id: paper_id, matches: [] });
        result.get(paper_id).matches.push({ field, value });
    }
    return [...result.values()];
}
function equal(actual, expected, description) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(`parity mismatch: ${description}`);
}
async function benchmark(fn, cases, rounds, reference) {
    for (const query of cases) equal(await fn(query), await reference(query), query);
    const samples = [];
    for (let i = 0; i < rounds; i++) {
        for (const query of cases) {
            const start = performance.now();
            await fn(query);
            samples.push(elapsed(start));
        }
    }
    samples.sort((a, b) => a - b);
    return { median_ms: samples[Math.floor(samples.length / 2)], p95_ms: samples[Math.floor(samples.length * .95)],
        cases: cases.length, rounds };
}
async function initializeSQLite(engine) {
    if (engine === "sqljs" || engine === "sqljs-projection") {
        await new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "/node_modules/sql.js/dist/sql-wasm-browser.js";
            script.onload = resolve;
            script.onerror = reject;
            document.head.append(script);
        });
        const SQL = await globalThis.initSqlJs({
            locateFile: name => "/node_modules/sql.js/dist/" + name,
        });
        return bytes => {
            const db = new SQL.Database(bytes);
            db.create_function("js_lower", value => value.toLowerCase());
            return {
                query: (sql, bind = []) => {
                    const statement = db.prepare(sql, bind);
                    const rows = [];
                    try { while (statement.step()) rows.push(statement.getAsObject()); }
                    finally { statement.free(); }
                    return rows;
                },
                readPapers: () => readPapers(db),
                close: () => db.close(),
            };
        };
    }
    const { default: init } = await import("/node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs");
    const sqlite = await init();
    return bytes => {
        const db = new sqlite.oo1.DB(":memory:", "c");
        const ptr = sqlite.wasm.allocFromTypedArray(bytes);
        const capi = sqlite.capi;
        const flags = capi.SQLITE_DESERIALIZE_READONLY | capi.SQLITE_DESERIALIZE_FREEONCLOSE;
        db.checkRc(capi.sqlite3_deserialize(db.pointer, "main", ptr, bytes.length, bytes.length, flags));
        db.createFunction("js_lower", (_context, value) => value.toLowerCase());
        return {
            query: (sql, bind = []) => db.exec({ sql, bind, rowMode: "object", returnValue: "resultRows" }),
            memory: () => sqlite.wasm.heap8u().byteLength,
            close: () => db.close(),
        };
    };
}

function yearCounts(papers) {
    const counts = new Map();
    for (const { year } of papers) counts.set(year, (counts.get(year) ?? 0) + 1);
    return [...counts].sort((a, b) => a[0] - b[0]);
}

function hydrateSearchRows(ids, rows) {
    const byId = new Map(ids.map(id => [id, { id, title: "", authors: [], venue: null, tags: [] }]));
    for (const { paper_id, field, value } of rows) {
        const paper = byId.get(paper_id);
        if (field === "author") paper.authors.push(value);
        else if (field === "tag") paper.tags.push(value);
        else paper[field] = value;
    }
    return [...byId.values()];
}

const analyticsSQL = "SELECT year, count(*) AS count FROM papers GROUP BY year ORDER BY year";

globalThis.runBenchmark = async (engine, size, rounds) => {
    const file = `/datasets/papers-${size}`;
    const result = { engine, size, rounds, crossOriginIsolated };
    let start = performance.now();
    if (engine === "javascript") {
        const { value, ms } = await timed(() => load(file + ".json", false));
        const papers = value.papers;
        result.data_fetch_parse_ms = ms;
        result.ready_ms = elapsed(start);
        result.search = await benchmark(query => projection(papers, query), queries, rounds,
            query => projection(papers, query));
        result.analytics = await benchmark(() => yearCounts(papers), ["year"], rounds, () => yearCounts(papers));
    } else if (engine === "duckdb") {
        const duckdb = await import("/duck-bundle.mjs");
        const dir = "/node_modules/@duckdb/duckdb-wasm/dist/";
        const worker = new Worker(dir + "duckdb-browser-eh.worker.js");
        const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.ERROR), worker);
        try {
            await db.instantiate(dir + "duckdb-eh.wasm");
            result.runtime_ms = elapsed(start);
            const { value: bytes, ms } = await timed(() => load(file + ".db", true));
            result.data_fetch_ms = ms;
            const attach = await timed(async () => {
                result.attach_stage = "register_file";
                await db.registerFileBuffer("papers.db", bytes);
                result.attach_stage = "connect";
                const conn = await db.connect();
                try {
                    result.attach_stage = "load_extension";
                    await conn.query("LOAD sqlite");
                    result.attach_stage = "attach";
                    await conn.query("ATTACH 'papers.db' AS literature (TYPE SQLITE, READ_ONLY)");
                    return conn;
                } catch (error) { await conn.close(); throw error; }
            });
            const conn = attach.value;
            result.open_ms = attach.ms;
            result.ready_ms = elapsed(start);
            try {
                const papers = (await load(file + ".json", false)).papers;
                const query = async () => (await conn.query(analyticsSQL.replace("FROM papers", "FROM literature.papers")))
                    .toArray().map(row => [Number(row.year), Number(row.count)]);
                result.analytics = await benchmark(query, ["year"], rounds, () => yearCounts(papers));
                result.status = "direct SQLite attachment verified";
            } finally { await conn.close(); }
        } catch (error) {
            result.status = "blocked";
            result.error = String(error);
            result.error_stack = error.stack;
            try {
                const startFallback = performance.now();
                const open = await initializeSQLite("sqljs");
                const bytes = await load(file + ".db", true);
                const sqlite = open(bytes);
                let rows;
                try { rows = sqlite.query("SELECT year FROM papers ORDER BY position"); }
                finally { sqlite.close(); }
                await db.registerFileText("years.csv", ["year", ...rows.map(row => row.year)].join("\n"));
                const conn = await db.connect();
                try {
                    await conn.query("CREATE TABLE years AS SELECT * FROM read_csv('years.csv', columns={'year':'INTEGER'}, header=true)");
                    result.fallback_setup_ms = elapsed(startFallback);
                    const papers = (await load(file + ".json", false)).papers;
                    const query = async () => (await conn.query(analyticsSQL.replace("FROM papers", "FROM years")))
                        .toArray().map(row => [Number(row.year), Number(row.count)]);
                    result.fallback_analytics = await benchmark(query, ["year"], rounds, () => yearCounts(papers));
                    result.fallback_status = "SQLite projection transferred as CSV in memory";
                } finally { await conn.close(); }
            } catch (fallbackError) { result.fallback_error = String(fallbackError); }
        } finally { await db.terminate(); }
    } else {
        const open = await initializeSQLite(engine);
        result.runtime_ms = elapsed(start);
        const { value: bytes, ms } = await timed(() => load(file + ".db", true));
        result.data_fetch_ms = ms;
        const { value: db, ms: openMs } = await timed(() => open(bytes));
        result.open_ms = openMs;
        result.ready_ms = elapsed(start);
        try {
            const ids = db.query("SELECT id FROM papers ORDER BY position").map(row => row.id);
            const papers = (await load(file + ".json", false)).papers;
            equal(ids, papers.map(paper => paper.id), "paper ids");
            const empty = ids.map(id => ({ id, matches: [] }));
            const search = query => query ? groups(db.query(searchSQL, [query.toLowerCase()])) : empty;
            if (engine !== "sqljs-projection") {
                result.search = await benchmark(search, queries, rounds, query => projection(papers, query));
            }
            const projected = await timed(() => hydrateSearchRows(ids, db.query(
                searchSQL.replace("WHERE instr(js_lower(value), ?) > 0", ""))));
            result.projection_ms = projected.ms;
            result.projected_search = await benchmark(query => projection(projected.value, query),
                queries, rounds, query => projection(papers, query));
            if (engine === "sqljs-projection") {
                const full = await timed(() => db.readPapers());
                result.full_records_ms = full.ms;
                result.full_records_search = await benchmark(query => projection(full.value, query),
                    queries, rounds, query => projection(papers, query));
            }
            const query = () => db.query(analyticsSQL).map(row => [row.year, row.count]);
            result.analytics = await benchmark(query, ["year"], rounds, () => yearCounts(papers));
            if (db.memory) result.wasm_linear_memory_bytes = db.memory();
        } finally { db.close(); }
    }
    result.resources = performance.getEntriesByType("resource")
        .filter(resource => !resource.name.endsWith(".json") && !resource.name.endsWith(".db"))
        .map(({ name, transferSize, decodedBodySize }) => ({ name: new URL(name).pathname, transferSize, decodedBodySize }));
    return result;
};
