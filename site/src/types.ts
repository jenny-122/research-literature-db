import type { searchFields } from "./search.js";

export type Annotation = {
    source_file: string;
    value: unknown;
    label?: string;
};

export type Annotations = {
    relevance: Annotation[];
    novelty: Annotation[];
    why_read: Annotation[];
    boundaries: Annotation[];
    ideas_to_try: Annotation[];
    transfer_limits: Annotation[];
    representation_notes: Annotation[];
    limitations: Annotation[];
    other: Annotation[];
};

export type SourceContext = {
    source_file: string;
    collection?: string;
    section?: string;
    original_id?: string | number;
    reason?: string;
    context?: unknown;
};

export type PaperUrls = {
    primary: string | null;
    pdf: string | null;
    code: string | null;
    data: string | null;
    other: string[];
};

export type SearchMatch = {
    field: (typeof searchFields)[number]["field"];
    value: string;
};

export type PaperIdentifiers = {
    doi: string | null;
    anthology_id: string | null;
    arxiv_id: string | null;
    source_ids: { source_file: string; id: string | number }[];
};

export type AnalysisRecord = {
    source_file: string;
    schema: string;
    analysis: unknown;
};

export type Paper = {
    id: string;
    title: string;
    authors: string[];
    year: number | null;
    venue: string | null;
    publication_status: string | null;
    identifiers: PaperIdentifiers;
    urls: PaperUrls;
    abstract: string | null;
    summary: string | null;
    tags: string[];
    related_projects: string[];
    collections: string[];
    source_contexts: SourceContext[];
    annotations: Annotations;
    analysis_records: AnalysisRecord[];
};

export type LiteratureDatabase = {
    schema_version: string;
    database_name: string;
    updated: string;
    description: string;
    collections: Record<string, unknown>;
    papers: Paper[];
};
