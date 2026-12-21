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
The website still uses `data/papers.json`; the generated SQLite file is not deployed or committed.

## adding papers

Use `docs/literature_ingestion_guide.md` when adding or merging a paper manually or with an LLM. It defines the deduplication order, field meanings, URL rules, and paper-record template.

After editing the database, validate it from the repository root:

```bash
python scripts/validate_literature.py
```

## version history

The current paper file is maintained directly. The original migration script and report are preserved in the [v4-final snapshot](https://github.com/jenny-122/research-literature-db/tree/v4-final), along with the pre-refactor data.

## site

The site reads from `data/papers.json` and is built with TypeScript, Vite, and [web-project-toolkit](https://github.com/jenny-122/web-project-toolkit).

To run the site locally:

```bash
npm install
npm run dev
```

The site deploys to GitHub Pages from `main`. The frontend separates data loading (`site/src/data.ts`), search (`site/src/search.ts`), rendering (`site/src/render.ts`), and application initialization (`site/src/app.ts`). The search field list determines the search match type and currently covers titles, authors, venues, and tags.

Shared appearance settings are normalized by the toolkit. The site keeps only its project storage key and V3 preference migration. Adjust the `--literature-*` CSS properties in `site/styles.css` for site-specific layout and typography. The toolkit supplies the responsive controls, typography, section spacing, and input height by default; they scale from 1024px upward. The literature site uses the shared title, caption, and input sizing properties and keeps only its application-specific layout overrides. The centered search and paper count span the page content area; left-aligned paper entries use a separate `--paper-gutter` of 5vw per side at 1024px and wider (zero below that). At 640px or less, the search placeholder is shortened to "Search".

## testing

```bash
npm run check
npm run build
npm test
python -m unittest discover -s tests -p 'test_*.py'
python scripts/validate_literature.py
```

The search tests use Node 24's built-in test runner. The Python tests check the active validator with synthetic paper records.
