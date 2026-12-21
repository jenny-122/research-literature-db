# literature ingestion guide

Use this guide when adding a paper to `data/papers.json`.

The database stores each paper once. If a paper is relevant to several projects, searches, or literature reviews, add those contexts to the existing paper record instead of creating another copy.

## deduplication order

Before creating a new paper record, check for an existing match in this order:

1. DOI
2. ACL Anthology ID, arXiv ID, or another stable publication identifier
3. normalized title + publication year
4. normalized title + first author

If the match is uncertain, do not merge automatically. Preserve the candidate separately for review.

## field roles

- `tags`: intrinsic topics, methods, representations, datasets, or research areas described by the paper.
- `research_areas`: broad methodological directions and application areas for which the paper is relevant. A paper may belong to multiple areas. Leave the list empty when relevance has not been evaluated.
- `collections`: reusable literature views or legacy collections in which the paper appeared.
- `source_contexts`: where the paper was encountered and why it was included there.
- `research_notes`: concise notes on relevance, limitations, and ideas. Use empty arrays until a meaningful note is available.
- `analysis_records`: detailed evidence-oriented paper analyses. Keep paper claims, analyst inferences, and uncertainty distinguishable inside these records.

## research areas

Use broad, lowercase, hyphenated labels in `research_areas`. The current approved areas are:

- `representation-learning`
- `knowledge-representation`
- `model-evaluation`
- `ml-systems`
- `nlp`
- `authorship-stylometry`
- `ai-in-education`
- `clinical-ai`
- `bioinformatics`

Research areas describe relevance to the literature review; they do not establish a paper's application domain. Use `tags` for specific topics and methods supported by the paper. Preserve distinctions between representation learning and knowledge representation, and between NLP and authorship analysis. Use `ica semantics` for papers that actually study ICA in relation to semantic representations.

The initial area assignments consolidate existing project labels and explicitly documented systems papers. They are provisional until a paper-level review. Existing collection membership is preserved until its separate review.

## tag conventions

- use lowercase labels, including acronyms in tags (use a hyphen for readability where helpful, e.g. `fast-ica`); preserve the original capitalization of titles, author names, and research notes;
- use ordinary spaced phrases and hyphenate compound modifiers such as `short-answer grading` and `cost-sensitive learning`;
- use one spelling for the same topic or method, and do not repeat a tag within a paper;
- keep scientifically distinct methods and concepts separate;
- keep relevance judgments in research notes; use tags for paper topics and methods.

Do not infer tags from missing metadata. Omit uncertain or overly broad tags until the paper is reviewed. Leave tags empty if the paper has not yet been classified.

## research notes

- `relevance`: why the paper matters to the research directions;
- `limitations`: evidence boundaries, applicability, and meaningful data or implementation constraints;
- `ideas`: research questions, experiments, and possible extensions.

Store concise, substantive notes as strings. Omit uncertain or redundant notes pending review. Historical search queries, reading priorities, verification logs, methodology flags, and review-depth records are not part of the active note structure. Preserve detailed evidence analyses under `analysis_records` without changing their existing schema.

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
2. keep the existing paper title unless the existing title is demonstrably incorrect;
3. append new `tags`, `research_areas`, and `collections` without duplicates;
4. append a `source_contexts` entry describing the new context;
5. preserve useful research notes in `research_notes`; distinguish paper findings from research interpretations and do not overwrite unresolved disagreements;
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
    "semantic similarity"
  ],
  "research_areas": [
    "representation-learning"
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
  "research_notes": {
    "relevance": [],
    "limitations": [],
    "ideas": []
  },
  "analysis_records": []
}
```

Use `null` or an empty array when the source does not establish a value. Do not create plausible-looking metadata merely to complete the template.


## validation

After changing the database, run `python scripts/validate_literature.py` from the repository root. The validator checks duplicate papers, URL policy, normalized topic and research-area labels, the three research-note fields, and the analysis-record list. Fix validation errors before committing the change.