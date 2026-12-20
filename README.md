# research-literature-db

Literature records for papers of interest across research projects.

The repository keeps the paper database separate from the instructions and code used to maintain it. Each paper should appear once in the canonical JSON. Project relevance, collection membership, provenance, annotations, and detailed analyses are attached to that record instead of creating duplicate paper files.

## live demo

[Try Research Literature DB now](https://jenny-122.github.io/research-literature-db/)

## repository layout

```text
research-literature-db/
├── data/
│   └── research_literature.json
├── docs/
│   └── literature_ingestion_guide.md
├── scripts/
│   ├── build_literature_db.py
│   └── validate_literature.py
├── site/
├── tests/
├── reports/
│   └── migration_report.json
├── .gitignore
└── README.md
```

## data

`data/research_literature.json` is the source of truth.

The database stores each paper once and uses fields such as `tags`, `related_projects`, `collections`, `source_contexts`, `annotations`, and `analysis_records` to preserve the different reasons a paper matters.

## adding papers

Use `docs/literature_ingestion_guide.md` when adding or merging a paper manually or with an LLM. It defines the deduplication order, field meanings, URL rules, and paper-record template.

After editing the database, validate it from the repository root:

```bash
python scripts/validate_literature.py
```

## rebuilding from legacy JSON

`scripts/build_literature_db.py` is a migration/rebuild script for the older overlapping JSON collections. It is not required for normal paper additions.

Legacy source files are intentionally not part of the canonical repository. If a rebuild is needed, place or materialize them in a local directory and run:

```bash
python scripts/build_literature_db.py \
  --input-dir legacy \
  --output data/research_literature.json \
  --report reports/migration_report.json
```

The `legacy/` directory is ignored by Git so the old duplicate collections do not get committed accidentally.

## site

The site reads from `data/research_literature.json` and is built with TypeScript, Vite, and [web-project-toolkit](https://github.com/jenny-122/web-project-toolkit).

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

The search tests use Node 24's built-in test runner. The migration and validator share their path, title normalization, and blocked-host rules in `scripts/literature_common.py`. The tests use synthetic paper records; the original legacy files are required to verify a full migration.
