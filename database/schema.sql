PRAGMA foreign_keys = ON;
PRAGMA user_version = 1;

CREATE TABLE database_metadata (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL CHECK (json_valid(value))
);

CREATE TABLE papers (
    id TEXT PRIMARY KEY NOT NULL,
    position INTEGER NOT NULL UNIQUE CHECK (position >= 0),
    title TEXT NOT NULL,
    year INTEGER NOT NULL,
    venue TEXT,
    publication_status TEXT,
    doi TEXT UNIQUE,
    anthology_id TEXT,
    arxiv_id TEXT,
    primary_url TEXT,
    pdf_url TEXT,
    code_url TEXT,
    data_url TEXT,
    abstract TEXT,
    summary TEXT
);
CREATE INDEX papers_year_position ON papers(year, position);
CREATE INDEX papers_venue_position ON papers(venue, position) WHERE venue IS NOT NULL;
CREATE INDEX papers_arxiv_id ON papers(arxiv_id) WHERE arxiv_id IS NOT NULL;
CREATE INDEX papers_anthology_id ON papers(anthology_id) WHERE anthology_id IS NOT NULL;

CREATE TABLE authors (
    name TEXT PRIMARY KEY NOT NULL
);

CREATE TABLE paper_authors (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    author_name TEXT NOT NULL REFERENCES authors(name),
    PRIMARY KEY (paper_id, position)
);
CREATE INDEX paper_authors_name ON paper_authors(author_name);

CREATE TABLE tags (
    label TEXT PRIMARY KEY NOT NULL
);

CREATE TABLE paper_tags (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    tag TEXT NOT NULL REFERENCES tags(label),
    PRIMARY KEY (paper_id, position),
    UNIQUE (paper_id, tag)
);
CREATE INDEX paper_tags_tag ON paper_tags(tag);

CREATE TABLE research_areas (
    label TEXT PRIMARY KEY NOT NULL
);

CREATE TABLE paper_research_areas (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    research_area TEXT NOT NULL REFERENCES research_areas(label),
    PRIMARY KEY (paper_id, position),
    UNIQUE (paper_id, research_area)
);
CREATE INDEX paper_research_areas_area ON paper_research_areas(research_area);

CREATE TABLE collections (
    id TEXT PRIMARY KEY NOT NULL,
    metadata TEXT NOT NULL CHECK (json_valid(metadata))
);

CREATE TABLE paper_collections (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    collection_id TEXT NOT NULL REFERENCES collections(id),
    PRIMARY KEY (paper_id, position),
    UNIQUE (paper_id, collection_id)
);
CREATE INDEX paper_collections_collection ON paper_collections(collection_id);

CREATE TABLE research_notes (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('relevance', 'limitations', 'ideas')),
    position INTEGER NOT NULL CHECK (position >= 0),
    note TEXT NOT NULL,
    PRIMARY KEY (paper_id, category, position)
);

CREATE TABLE paper_other_urls (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    url TEXT NOT NULL,
    PRIMARY KEY (paper_id, position)
);

CREATE TABLE paper_source_ids (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    PRIMARY KEY (paper_id, position)
);

CREATE TABLE source_contexts (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    PRIMARY KEY (paper_id, position)
);

CREATE TABLE analysis_records (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    PRIMARY KEY (paper_id, position)
);
