import type { LiteratureDatabase, Paper } from "./types.js";

const dataUrl = new URL("../../data/research_literature.json", import.meta.url).href;

export async function loadPapers(): Promise<Paper[]> {
    const response = await fetch(dataUrl);

    if (!response.ok) {
        throw new Error(`could not load literature database: ${response.status}`);
    }

    const database: LiteratureDatabase = await response.json();
    return database.papers;
}
