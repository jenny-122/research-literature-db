import * as duckdb from "@duckdb/duckdb-wasm";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import type { Paper } from "./types.js";

type Cell = string | number | null;

function csv(columns: string[], rows: Cell[][]): string {
    return [columns, ...rows].map(row => row.map(value =>
        value === null ? "" : '"' + String(value).replaceAll('"', '""') + '"',
    ).join(",")).join("\n");
}

async function importTable(
    database: duckdb.AsyncDuckDB,
    connection: duckdb.AsyncDuckDBConnection,
    name: string,
    columns: Record<string, string>,
    rows: Cell[][],
): Promise<void> {
    const file = name + ".csv";
    await database.registerFileText(file, csv(Object.keys(columns), rows));
    try {
        const schema = Object.entries(columns).map(([column, type]) => "'" + column + "':'" + type + "'").join(",");
        await connection.query(`
            CREATE TABLE ${name} AS SELECT * FROM read_csv('${file}',
                columns={${schema}}, header=true, auto_detect=false, delim=',', quote='"', escape='"')
        `);
    } finally {
        await database.dropFile(file);
    }
}

export async function openAnalytics(papers: Paper[]) {
    const bundle = await duckdb.selectBundle({
        eh: { mainModule: ehWasm, mainWorker: ehWorker },
        mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    });
    const worker = new Worker(bundle.mainWorker!);
    const database = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.ERROR), worker);
    try {
        await database.instantiate(bundle.mainModule);
        const connection = await database.connect();
        try {
            await importTable(database, connection, "papers",
                { id: "VARCHAR", title: "VARCHAR", year: "INTEGER" },
                papers.map(paper => [paper.id, paper.title, paper.year]));
            const relations = [
                { table: "paper_authors", column: "author_name", field: "authors" },
                { table: "paper_tags", column: "tag", field: "tags" },
                { table: "paper_research_areas", column: "research_area", field: "research_areas" },
                { table: "paper_collections", column: "collection_id", field: "collections" },
            ] as const;
            for (const { table, column, field } of relations) {
                await importTable(database, connection, table, { paper_id: "VARCHAR", [column]: "VARCHAR" },
                    papers.flatMap(paper => paper[field].map(value => [paper.id, value])));
            }
            return {
                connection,
                async close() {
                    try { await connection.close(); }
                    finally { await database.terminate(); }
                },
            };
        } catch (error) {
            await connection.close();
            throw error;
        }
    } catch (error) {
        await database.terminate();
        throw error;
    }
}

const topPairLimit = 10;

export async function summarizeAnalytics(connection: duckdb.AsyncDuckDBConnection) {
    const years = await connection.query("SELECT year, count(*) AS count FROM papers GROUP BY year ORDER BY year DESC");
    const pairs = await connection.query(`
        SELECT t.tag, r.research_area, count(*) AS count
        FROM paper_tags t JOIN paper_research_areas r USING (paper_id)
        GROUP BY t.tag, r.research_area
        ORDER BY count DESC, t.tag, r.research_area LIMIT ${topPairLimit}
    `);
    return {
        years: years.toArray().map(row => [row.year === null ? "Unknown" : String(row.year), Number(row.count)] as const),
        pairs: pairs.toArray().map(row => [String(row.tag), String(row.research_area), Number(row.count)] as const),
    };
}
