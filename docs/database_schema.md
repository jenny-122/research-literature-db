# sqlite and duckdb experiment

This branch tests a SQLite storage schema and DuckDB as a query interface. The deployed site and ingestion guide still use `data/papers.json`. Until a later migration is approved, edit the JSON source, not the generated database.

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

The SQLite extension is installed by DuckDB as needed (network access required on first install). Without DuckDB installed, the two integration tests skip; SQLite tests still run.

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
- Browser/WASM compatibility, REST APIs, and deployment remain untested. Playwright will be relevant once the database is connected to the website.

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

The selected architecture for this branch is SQLite for storage, retrieval, and validated writes; DuckDB for optional analytical queries using a read-only SQLite attachment. SQLite connections performing writes must enable foreign keys before starting a transaction. The integration test verifies that native SQLite writes are visible through the read-only DuckDB attachment, and rejects DuckDB inserts, updates, and deletes on that attachment. This avoids relying on application-side checks as a substitute for the database constraints. Concurrent workloads and browser/WASM behavior have not yet been evaluated.
