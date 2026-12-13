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
    original_id?: string;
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
    field: "title" | "author" | "venue" | "tag";
    value: string;
};

export type Paper = {
    id: string;
    title: string;
    authors: string[];
    year: number | null;
    venue: string | null;
    publication_status: string | null;
    urls: PaperUrls;
    tags: string[];
    related_projects: string[];
    collections: string[];
    source_contexts: SourceContext[];
    annotations: Annotations;
};

export type LiteratureDatabase = {
    schema_version: string;
    database_name: string;
    updated: string;
    description: string;
    papers: Paper[];
};
