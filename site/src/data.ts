import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import { openReadOnlyDatabase, readPapers } from "./database.js";
import type { Paper } from "./types.js";

const dataUrl = new URL("../../data/site-papers.db", import.meta.url).href;

export async function openLiteratureDatabase(): Promise<Database> {
    const [SQL, response] = await Promise.all([
        initSqlJs({ locateFile: () => wasmUrl }),
        fetch(dataUrl),
    ]);

    if (!response.ok) {
        throw new Error(`could not load literature database: ${response.status}`);
    }

    return openReadOnlyDatabase(SQL, new Uint8Array(await response.arrayBuffer()));
}

export async function loadPapers(): Promise<Paper[]> {
    const database = await openLiteratureDatabase();
    try {
        return readPapers(database);
    } finally {
        database.close();
    }
}
