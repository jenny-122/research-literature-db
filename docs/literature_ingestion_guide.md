# literature ingestion guide

Use this guide when adding a paper to `data/research_literature.json`.

The canonical database stores each paper once. If a paper is relevant to several projects, searches, or literature reviews, add those contexts to the existing paper record instead of creating another copy.

## deduplication order

Before creating a new paper record, check for an existing match in this order:

1. DOI
2. ACL Anthology ID, arXiv ID, or another stable publication identifier
3. normalized title + publication year
4. normalized title + first author

If the match is uncertain, do not merge automatically. Preserve the candidate separately for review.

## field roles

- `tags`: intrinsic topics, methods, representations, datasets, or research areas described by the paper.
- `related_projects`: Jenny's projects or research threads for which the paper is relevant.
- `collections`: reusable literature views or legacy collections in which the paper appeared.
- `source_contexts`: where the paper was encountered and why it was included there.
- `annotations`: source-specific relevance notes, limitations, ideas, boundaries, or representation notes.
- `analysis_records`: detailed evidence-oriented paper analyses. Keep paper claims, analyst inferences, and uncertainty distinguishable inside these records.

## url rules

Store only stable, externally useful URLs such as publisher pages, ACL Anthology pages, arXiv pages, DOI links, public code repositories, and dataset pages.

Do not store:

- ChatGPT Library links
- `sandbox:` links
- local filesystem paths
- temporary workspace or connector URLs
- authenticated/private session links

If no stable public URL is known, use `null` instead of inserting an internal link.

## merge rules

When a matching paper already exists:

1. fill missing bibliographic facts only when the new source establishes them;
2. keep the canonical paper title unless the existing title is demonstrably incorrect;
3. append new `tags`, `related_projects`, and `collections` without duplicates;
4. append a `source_contexts` entry describing the new context;
5. preserve source-specific judgments in `annotations` rather than overwriting older notes;
6. attach a detailed evidence review under `analysis_records` rather than creating another paper record;
7. preserve disagreements between sources instead of silently choosing one;
8. do not infer missing DOI, authors, venue, results, datasets, or limitations.

## paper record template

```json
{
  "id": "stable-human-readable-id",
  "title": "Full paper title",
  "authors": [
    "Author One",
    "Author Two"
  ],
  "year": 2026,
  "venue": "Venue or publication outlet",
  "publication_status": "peer-reviewed conference paper",
  "identifiers": {
    "doi": "10.xxxx/xxxxx",
    "anthology_id": null,
    "arxiv_id": null,
    "source_ids": []
  },
  "urls": {
    "primary": "https://stable-public-paper-page.example",
    "pdf": null,
    "code": null,
    "data": null,
    "other": []
  },
  "abstract": null,
  "summary": "Concise factual summary grounded in the paper or trusted publication metadata.",
  "tags": [
    "method-or-topic"
  ],
  "related_projects": [
    "project-or-research-thread"
  ],
  "collections": [
    "collection-id"
  ],
  "source_contexts": [
    {
      "source_file": "source-or-import-name.json",
      "collection": "collection-id",
      "section": "optional theme",
      "original_id": "optional source-specific id",
      "reason": "Why this paper was included in this context."
    }
  ],
  "annotations": {
    "relevance": [],
    "novelty": [],
    "why_read": [],
    "boundaries": [],
    "ideas_to_try": [],
    "transfer_limits": [],
    "representation_notes": [],
    "limitations": [],
    "other": []
  },
  "analysis_records": []
}
```

Use `null` or an empty array when the source does not establish a value. Do not create plausible-looking metadata merely to complete the template.


## validation

After changing the canonical database, run `python scripts/validate_literature.py` from the repository root. Fix validation errors before committing the change.