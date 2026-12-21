# sqlite and duckdb experiment

This branch tests a SQLite storage schema and DuckDB as a query interface. The current authoring workflow and ingestion guide still use `data/papers.json`. The feature branch website reads a disposable SQLite snapshot; the deployed main branch is unchanged. Until a later authoring migration is approved, edit the JSON source.

## schema

`database/schema.sql` defines the first relational schema (`PRAGMA user_version = 1`). The original JSON schema version remains in `database_metadata`.

| table | purpose |
| --- | --- |
| `papers` | existing stable paper ids, bibliographic fields, identifiers, primary URLs, abstracts, summaries |
| `authors`, `paper_authors` | exact author display names and ordered paper-author relationships |
| `tags`, `paper_tags` | normalized topic labels and paper assignments |
| `research_areas`, `paper_research_areas` | broad research directions and paper assignments |
| `collections`, `paper_collections` | existing collection definitions and membership |
| `research_notes` | ordered relevance, limitations, and ideas |
| `analysis_records` | one unchanged JSON object per detailed analysis |
| `source_contexts`, `paper_source_ids` | ordered provenance and source-specific identifiers |
| `paper_other_urls` | ordered additional URLs |
| `database_metadata` | original top-level metadata |

Exact author names are shared lookup labels, not verified author identities. No name reconciliation, tag review, or inference of missing metadata occurs. List positions preserve the order of papers, authors, labels, notes, and provenance. Collection definitions, source contexts, source ids, and detailed analyses retain their varying JSON structure. Empty lists are represented by no child rows; nullable bibliographic fields remain NULL.

## create the database

Run from the repository root using Python with SQLite JSON support (tested with Python 3.12):

```bash
python scripts/migrate.py
```

The script creates `data/papers.db`, validates the source, and checks SQLite integrity and foreign keys. It refuses to overwrite an existing database; use a separate path to repeat the experiment:

```bash
python scripts/migrate.py --output /tmp/literature-test.db
```

The generated database is ignored by Git during this experiment. The reproducible schema, migration, tests, and original JSON remain versioned. Do not delete a database containing edits you want to keep.

## use duckdb

DuckDB is optional for the migration itself. To run the integration tests and local analytical queries:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install duckdb==2.0.1
python -m unittest discover -s tests -p 'test_*.py'
```

The SQLite extension is installed by DuckDB as needed (network access required on first install). Without DuckDB installed, the three integration tests skip; SQLite tests still run.

```python
import duckdb

with duckdb.connect() as con:
    con.execute("ATTACH 'data/papers.db' AS literature (TYPE SQLITE, READ_ONLY)")
    print(con.execute("""
        SELECT tag, count(*) AS papers
        FROM literature.paper_tags
        GROUP BY tag
        ORDER BY papers DESC, tag
    """).fetchall())
```

A native DuckDB connection can attach the existing SQLite file without copying its tables. Read-only DuckDB analysis is the safe default for this experiment.

## findings

- Migrated 145 papers, 734 author entries (660 distinct labels), 444 tag assignments (195 labels), 158 research-area assignments (6 assigned areas), 198 collection memberships, 108 source identifiers, 198 source contexts, 282 research notes, and 7 detailed analysis records.
- Exact reconstruction of the original JSON, including list order and missing values, passes.
- Native SQLite checks reject orphaned references and invalid note categories and cascade paper deletion.
- Native DuckDB 2.0.1 reads and joins SQLite tables, extracts fields from analysis JSON, and persists a title update to a temporary copy.
- A deliberate orphan insertion through a writable DuckDB attachment was accepted in the tested environment. A subsequent SQLite `PRAGMA foreign_key_check` detected the violation. Do not assume DuckDB writes enforce SQLite foreign keys or cascades. Keep relational writes in SQLite with `PRAGMA foreign_keys = ON` until a safe DuckDB write strategy is verified.
- At this initial stage, browser/WASM compatibility, REST APIs, and deployment had not been tested. See the later browser retrieval section for the integrated feature branch.

See the [DuckDB SQLite extension documentation](https://duckdb.org/docs/stable/core_extensions/sqlite).

## write safety follow-up

Using DuckDB 2.0.1, independent temporary copies of the same SQLite file were used for each operation. SQLite connections explicitly enabled foreign keys. A native SQLite connection inspected the results after each write.

| operation | SQLite | DuckDB with SQLite attachment |
| --- | --- | --- |
| insert valid paper | accepted | accepted |
| duplicate paper id | rejected | rejected |
| duplicate DOI | rejected | rejected |
| orphan paper-tag reference | rejected | accepted; 1 violation |
| invalid note category | rejected | rejected |
| delete a paper with related records | accepted; no violations | accepted; 18 violations |
| insert then roll back | inserted paper absent; no violations | inserted paper absent; no violations |
| batch with invalid tag reference | rejected | accepted before explicit rollback |
| valid paper and tag insertion | accepted | accepted |

An ordinary DuckDB `PRAGMA foreign_keys=ON` was rejected. Forwarding the SQLite pragma through `sqlite_query` returned a subsequent foreign key setting of zero. Retaining the SQLite connection with `sqlite_keep_database_open` did not change that result. Supplying the pragma through the per-query `preliminary_queries` option, with and without the retained connection, also accepted an orphan reference. None of these tested approaches provided reliable enforcement.

The selected architecture for this branch is SQLite for storage, retrieval, and validated writes; DuckDB for optional analytical queries using a read-only SQLite attachment. SQLite connections performing writes must enable foreign keys before starting a transaction. The integration test verifies that native SQLite writes are visible through the read-only DuckDB attachment, and rejects DuckDB inserts, updates, and deletes on that attachment. This avoids relying on application-side checks as a substitute for the database constraints. Concurrent workloads were not evaluated; browser/WASM behavior is covered in the later experiment.

## relational queries and indexes

SQLite already indexes paper ids, unique DOIs, ordered child rows, and exact author, tag, research-area, and collection lookups. Before adding indexes, identical queries were executed on the 145-paper database and a temporary indexed copy (SQLite 3.55.0). `EXPLAIN QUERY PLAN` described the access paths; every query returned the same ordered results before and after.

| operation | sample | result | baseline | indexed |
| --- | --- | ---: | --- | --- |
| paper id | known stable id | 1 | primary key search | unchanged |
| year | 2026 | 25 | scan | year index search |
| venue | ICML 2025 | 5 | scan | venue index search |
| arXiv id | 2602.00020 | 1 | scan | arXiv index search |
| ACL Anthology id | 2026.acl-long.2018 | 1 | scan | anthology index search |
| tag | rubrics | 13 | tag index search | unchanged |
| author | Andrea Horbach | 4 | author index search | unchanged |
| research area | nlp | 28 | area index search | unchanged |
| collection | lit-search-results | 24 | collection index search | unchanged |
| tag and area | rubrics + ai-in-education | 12 | indexed joins | unchanged |
| title substring | representation | 8 | scan | scan |
| publication year counts | all years | 22 groups | scan + group sort | covering year index scan |

Four new indexes are defined in `database/schema.sql`: year and venue include paper position for stable ordering within an exact match; the venue, arXiv, and anthology indexes exclude NULL values. Identifier indexes are intentionally non-unique: this change does not introduce new identity constraints. The temporary database grew from 856,064 to 872,448 bytes (16 KiB, about 1.9%) after creating these indexes. This is an access-path experiment, not a latency benchmark; timings and scaling will be measured separately.

For a newly generated database, use `python scripts/migrate.py --output /tmp/literature-indexed.db`. The generated experimental database is not committed, and the migration refuses to overwrite existing files.

### sqlite retrieval

Exact tag and research-area intersection; bind the two parameters in application code. Each paper appears once because the junction tables enforce unique memberships.

```sql
SELECT p.id, p.title, p.year
FROM paper_tags t
JOIN papers p ON p.id = t.paper_id
JOIN paper_research_areas r ON r.paper_id = p.id
WHERE t.tag = ? AND r.research_area = ?
ORDER BY p.position;
```

Exact year filtering and ordered author retrieval:

```sql
SELECT id, title FROM papers WHERE year = ? ORDER BY position;

SELECT author_name FROM paper_authors
WHERE paper_id = ? ORDER BY position;
```

### duckdb analysis

With the read-only attachment described above, count topic/research-area co-occurrences without flattening or changing the underlying taxonomy:

```sql
SELECT t.tag, r.research_area, count(*) AS papers
FROM literature.paper_tags t
JOIN literature.paper_research_areas r ON r.paper_id = t.paper_id
GROUP BY t.tag, r.research_area
ORDER BY papers DESC, t.tag, r.research_area;
```

Sample findings: 12 papers have both rubrics and ai-in-education; 9 papers have both ica semantics and representation-learning. The current source has 28 papers without topic tags and 15 without research-area assignments. These are coverage measurements of existing metadata, not verified paper classifications; a paper may belong to multiple areas.

### search boundary

The current website uses case-insensitive literal substring matching across titles, authors, venues, and tags, retaining original result order and individual match labels. A normal SQLite B-tree helps exact lookups and some prefix/range queries; it does not make arbitrary interior substring queries indexed. SQLite's built-in case folding also differs from JavaScript for some Unicode text. No change to the search implementation, results, FTS ranking, or frontend has been made. Full-text/trigram options and exact parity tests belong to the next search-performance experiment.

See [search performance experiment](search_benchmark.md) for the measured substring and FTS5 comparisons.

See [browser WASM experiment](wasm_benchmark.md) for isolated Chromium runtime tests and the SQLite-sourced search projection.


## browser retrieval and future editing

`npm run dev` and `npm run build` call `scripts/build_site_database.py` to create `data/site-papers.db` atomically from the validated JSON source. The build ships this SQLite file and the local sql.js WebAssembly asset. The JSON is not included in the frontend bundle. The build never touches `data/papers.db`; both generated files are ignored by Git.

`site/src/data.ts` fetches the snapshot, and `site/src/database.ts` opens it with `PRAGMA query_only = ON` and `PRAGMA foreign_keys = ON`. `site/src/database.ts` reconstructs the existing `Paper` records with their original IDs, order, nested metadata, and missing values. The connection then closes, and the existing JavaScript search runs over those records. A separate connection can reopen the snapshot for further retrieval if needed; DuckDB uses already retrieved records.

Future editing belongs in a separate writable connection or local maintenance workflow using SQLite transactions, foreign key enforcement, and validation. A successful edit should refresh the in-memory records; publishing an edited database will require replacing the snapshot input step when the authoring workflow changes. Static GitHub Pages cannot update the repository from the browser. The current read-only connection never exports or persists changes.

The browser architecture is sql.js for retrieval, JavaScript for search, and separately loaded DuckDB analytics. Direct DuckDB WASM extension troubleshooting and REST API work are postponed. Native DuckDB read-only analysis remains available independently.


## browser analytics

`site/src/analytics.ts` imports selected SQLite-sourced records into independent in-memory DuckDB tables: `papers` (id, title, year), `paper_authors`, `paper_tags`, `paper_research_areas`, and `paper_collections`. CSV data is registered in memory, imported using explicit column types, and removed after import. No SQLite connection or original database file is writable through DuckDB. Abstracts, notes, and other metadata are not copied into the analytics engine until a query requires them.

The non-threaded WASM bundle is selected for browser compatibility (EH or MVP); worker, WASM and JavaScript are served locally. The pinned `@duckdb/duckdb-wasm@1.33.1-dev57.0` matches the prior experiment. Both the analytics panel and its loading mode are owned by this repository, independently of the toolkit appearance configuration. The default is preload after search is ready; on demand waits for the panel to open. Loading preferences are stored locally.

The initial queries count papers by year and compute the ten most frequent tag/research-area intersections. These are full-corpus counts, independent of the current search filter. The mounted component retains its analytical connection until destroyed or the page is left. Future database edits should invalidate and rebuild the in-memory DuckDB tables after updating the search records. No editing or persistence interface is introduced.
