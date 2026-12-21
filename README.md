# research-literature-db

Literature records for papers of interest across research projects.

The repository keeps the paper database separate from the instructions and code used to maintain it. Each paper should appear once in `data/papers.json`. Research areas, collection membership, provenance, research notes, and detailed analyses are attached to that record instead of creating duplicate paper files.

## live demo

[Try Research Literature DB now](https://jenny-122.github.io/research-literature-db/)

## repository layout

```text
research-literature-db/
├── data/
│   └── papers.json
├── docs/
│   └── literature_ingestion_guide.md
├── scripts/
│   ├── literature_common.py
│   └── validate_literature.py
├── site/
├── tests/
├── .gitignore
└── README.md
```

## data

`data/papers.json` is the source of truth.

The database stores each paper once and uses fields such as `tags`, `research_areas`, `collections`, `source_contexts`, `research_notes`, and `analysis_records` to preserve the different reasons a paper matters.

## database experiment

The SQLite and DuckDB experiment is documented in [database schema](docs/database_schema.md).
Run `python scripts/migrate.py` to create a local `data/papers.db` from the current JSON.
The feature branch website reads a separate, disposable SQLite snapshot (`data/site-papers.db`) through sql.js. It is built automatically from the current JSON by `npm run dev` and `npm run build`. Neither generated file is committed; the site build includes only the SQLite snapshot. The experimental local `data/papers.db` is never overwritten by the site build. Database editing and migration of the authoring workflow are separate future steps.

## adding papers

Use `docs/literature_ingestion_guide.md` when adding or merging a paper manually or with an LLM. It defines the deduplication order, field meanings, URL rules, and paper-record template.

After editing the database, validate it from the repository root:

```bash
python scripts/validate_literature.py
```

## version history

The current paper file is maintained directly. The original migration script and report are preserved in the [v4-final snapshot](https://github.com/jenny-122/research-literature-db/tree/v4-final), along with the pre-refactor data.

## site

The site reads its SQLite snapshot through sql.js (WebAssembly), reconstructs paper records once, and searches them in JavaScript. It is built with TypeScript, Vite, and [web-project-toolkit](https://github.com/jenny-122/web-project-toolkit).

To run the site locally, use Node 24 and Python 3 with SQLite JSON support:

```bash
npm install
npm run dev
```

The site deploys to GitHub Pages from `main`. The frontend separates read-only database loading (`site/src/data.ts`), record retrieval (`site/src/database.ts`), search (`site/src/search.ts`), rendering (`site/src/render.ts`), and application initialization (`site/src/app.ts`). The search field list determines the search match type and currently covers titles, authors, venues, and tags.

Shared appearance settings are normalized by the toolkit. The site keeps only its project storage key and V3 preference migration. Adjust the `--literature-*` CSS properties in `site/styles.css` for site-specific layout and typography. The toolkit supplies the responsive controls, typography, section spacing, and input height by default; they scale from 1024px upward. The literature site uses the shared title, caption, and input sizing properties and keeps only its application-specific layout overrides. The centered search and paper count span the page content area; left-aligned paper entries use a separate `--paper-gutter` of 5vw per side at 1024px and wider (zero below that). At 640px or less, the search placeholder is shortened to "Search".

## literature filters

The filter panel is collapsed by default. Research area and year are single-select filters, topic tags are searchable multi-select checkboxes, and paper tags can be clicked to add or remove exact matches. Selected tags match all (AND) by default, or any (OR) when configured. Other filter categories combine by AND with the existing substring search; the missing-tags filter is useful for metadata review. Clear filters retains the current search text.

Filter options come directly from SQLite-sourced paper records; filtering is performed in memory alongside JavaScript search. The tag menu wraps labels and scrolls independently within the visible browser viewport. Selected filters appear as removable labels beneath the panel. Mobile uses one column, tablet two columns with topic tags spanning both, and desktop/ultrawide three equal-width columns. Paper gutters and analytics remain independent. DuckDB analytical results cover the full database, not the filtered subset.

## analytics

Open **Literature analytics** below the paper count to view publication-year counts and the ten most frequent tag/research-area pairs across the current database. Its DuckDB loading preference is saved in the browser:

| mode | behavior |
| --- | --- |
| Preload (default) | initialize DuckDB in the background after the paper list is available |
| On demand | initialize DuckDB when the analytics panel is opened |

Changing to on demand prevents preloading on the next page visit; the already initialized runtime is retained for the current page. DuckDB receives selected paper and relationship tables from the SQLite-sourced records in memory. The runtime is bundled locally with the site, so it does not need a CDN or the SQLite extension. Search continues independently if analytics fails. The selected DuckDB worker and WASM add approximately 37–42 MB of uncompressed assets when loaded; only the compatible bundle is fetched. See [database schema](docs/database_schema.md) for the data boundary.

## testing

```bash
npm run check
npm run build
npm test
python -m unittest discover -s tests -p 'test_*.py'
python scripts/validate_literature.py
```

The Node tests check search behavior and exact reconstruction of every paper from SQLite. The Python tests check ingestion, validation, and database integrity.

Optional browser smoke test (requires Python Playwright and Chromium; no runtime dependency):

```bash
npm run build
python scripts/test_site_browser.py
```

Pass `--chromium /path/to/chromium` to use an existing Chromium executable. The browser test serves the production build under a project subpath and checks database loading, search, filters, and analytics at mobile, tablet, desktop, and ultrawide sizes. The filter tests include equal column sizing, viewport bounds, long tags, scrolling, and combined search and filter results. It also checks both loading preferences and analytics failure isolation.

The website is read-only. Future editing can use the existing SQLite schema and a separate write connection with foreign keys enabled; refresh the in-memory search records after successful changes. REST API development, direct DuckDB SQLite attachment in the browser, and browser editing are deferred. See [database schema](docs/database_schema.md) and [browser WASM experiment](docs/wasm_benchmark.md).
