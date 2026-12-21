import type { Database, SqlJsStatic } from "sql.js";
import type { Paper } from "./types.js";

export function openReadOnlyDatabase(SQL: SqlJsStatic, bytes: Uint8Array): Database {
    const database = new SQL.Database(bytes);
    try {
        database.run("PRAGMA query_only = ON; PRAGMA foreign_keys = ON;");
        return database;
    } catch (error) {
        database.close();
        throw error;
    }
}

function orderedValues(table: string, column: string, json = false, condition = ""): string {
    return `json((
        SELECT json_group_array(${json ? "json(value)" : "value"}) FROM (
            SELECT ${column} AS value FROM ${table}
            WHERE paper_id = p.id ${condition} ORDER BY position
        )
    ))`;
}

const paperQuery = `
    SELECT json_object(
        'id', p.id,
        'title', p.title,
        'authors', ${orderedValues("paper_authors", "author_name")},
        'year', p.year,
        'venue', p.venue,
        'publication_status', p.publication_status,
        'identifiers', json_object(
            'doi', p.doi,
            'anthology_id', p.anthology_id,
            'arxiv_id', p.arxiv_id,
            'source_ids', ${orderedValues("paper_source_ids", "payload", true)}
        ),
        'urls', json_object(
            'primary', p.primary_url,
            'pdf', p.pdf_url,
            'code', p.code_url,
            'data', p.data_url,
            'other', ${orderedValues("paper_other_urls", "url")}
        ),
        'abstract', p.abstract,
        'summary', p.summary,
        'tags', ${orderedValues("paper_tags", "tag")},
        'research_areas', ${orderedValues("paper_research_areas", "research_area")},
        'collections', ${orderedValues("paper_collections", "collection_id")},
        'source_contexts', ${orderedValues("source_contexts", "payload", true)},
        'research_notes', json_object(
            'relevance', ${orderedValues("research_notes", "note", false, "AND category = 'relevance'")},
            'limitations', ${orderedValues("research_notes", "note", false, "AND category = 'limitations'")},
            'ideas', ${orderedValues("research_notes", "note", false, "AND category = 'ideas'")}
        ),
        'analysis_records', ${orderedValues("analysis_records", "payload", true)}
    ) AS paper FROM papers p ORDER BY p.position
`;

export function readPapers(database: Database): Paper[] {
    const result = database.exec(paperQuery)[0];
    return result ? result.values.map(([paper]) => JSON.parse(paper as string) as Paper) : [];
}
