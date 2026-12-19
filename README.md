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

The site deploys to GitHub Pages from `main`.
