# search performance experiment

The current site searches titles, authors, venues, and tags using case-insensitive literal substrings. It returns papers in the original order, with each matching field and its original value. The website trims input before calling the search function; the tested function itself does not trim. Research areas, abstracts, and notes are not searched yet.

## methods

| method | operation |
| --- | --- |
| existing JavaScript | use the unchanged `getSearchResults` function |
| SQLite substring scan | flatten the four relational fields into ordered searchable values; use `instr(normalized, ?)` |
| SQLite word FTS5 | use the default tokenizer as a candidate filter followed by the exact literal check |
| SQLite trigram FTS5 | index JavaScript-lowercased values with `tokenize='trigram case_sensitive 1'`, quote search phrases, and verify candidates with `instr` |

The experiment reads the relational fields from `papers.db` through a read-only connection and asserts their exact correspondence with the existing JSON search fields. It materializes the searchable values and FTS tables only in an in-memory database. The source file is not modified. No persistent FTS index, frontend integration, or synchronization logic has been introduced.

Trigram matching uses three Unicode characters at a time. Queries shorter than three code points fall back to the SQLite substring scan. Empty queries return all paper ids with empty match lists; malformed Unicode and NUL queries use the existing JavaScript function. Corpus values with NUL or malformed Unicode are rejected by this prototype. Using JavaScript lowercasing for indexed values and queries retains the existing case-conversion rules; keeping original values separately preserves match labels. This is tested parity, not a proof for all possible Unicode inputs.

See [SQLite FTS5 tokenizers](https://sqlite.org/fts5.html#the_trigram_tokenizer) for trigram behavior and limitations.

## reproducibility

Run from the repository root with Node 24 and built-in SQLite compiled with FTS5 support:

```bash
python scripts/migrate.py --output /tmp/literature-search.db
node scripts/benchmark_search.mjs --db /tmp/literature-search.db --copies 1 --rounds 20
node scripts/benchmark_search.mjs --db /tmp/literature-search.db --copies 10 --rounds 20
node scripts/benchmark_search.mjs --db /tmp/literature-search.db --copies 100 --rounds 20
```

The default database path is `data/papers.db` if already generated. The benchmark requires the same data as the current JSON. The 10x and 100x samples repeat the real records with unique synthetic ids; the larger corpora do not contain newly acquired papers.

## correctness

Node v24.24.0 and its SQLite 3.54.1 build were used. The test suite generates 1,616 queries from actual titles, authors, venues, and tags, including interior substrings, case, whitespace, literal punctuation, and non-ASCII text. It also exercises 17 synthetic Unicode and punctuation queries. The reference is the project's current JavaScript search function, and equality includes paper order and match labels and values.

| method | real-data query results | targeted fixtures |
| --- | --- | --- |
| SQLite substring scan | 1,616/1,616 matched | 17/17 matched |
| SQLite trigram + fallbacks and literal check | 1,616/1,616 matched | 17/17 matched |
| default word FTS + literal check | 63/1,616 matched (1,553 mismatches, 0 errors) | not used for feature parity |

The high word-search mismatch rate is specific to the deliberately substring-heavy test suite. It is not a measured failure rate for normal user searches; standard word tokenization misses partial words. The trigram query plan used an FTS virtual table MATCH index, then rowid lookups and an ordering step.

## latency snapshot

One local run at each corpus size, 20 repetitions of 13 mixed queries. Numbers in milliseconds include searching and constructing the common result projection (paper id plus ordered matches). They exclude database download, persistent-index loading, index build time, full paper hydration, and browser rendering.

| papers | JavaScript median / p95 | SQLite scan median / p95 | trigram median / p95 |
| ---: | ---: | ---: | ---: |
| 145 (actual) | 0.108 / 0.431 | 0.143 / 1.301 | 0.055 / 1.261 |
| 1,450 (synthetic) | 1.053 / 3.077 | 1.702 / 16.187 | 0.677 / 17.049 |
| 14,500 (synthetic) | 12.647 / 28.066 | 18.062 / 158.882 | 5.005 / 144.995 |

For the subset of benchmark queries with at least three characters:

| papers | JavaScript median / p95 | SQLite scan median / p95 | trigram median / p95 |
| ---: | ---: | ---: | ---: |
| 145 | 0.104 / 0.483 | 0.140 / 0.302 | 0.052 / 0.121 |
| 1,450 | 1.036 / 3.039 | 1.652 / 3.332 | 0.639 / 2.063 |
| 14,500 | 12.371 / 28.066 | 17.852 / 29.882 | 4.575 / 15.754 |

The broad short-query fallback and materialization of numerous matching rows affect the SQL p95. Timings vary with environment and query mix; these are in-process Node results on warm in-memory projections, not WASM or API performance or a comparison of actual unique larger datasets.

## storage and setup

The in-memory search projection is additional to the relational database. The trigram size below is the extra pages added by the FTS table; the word FTS comparison index is excluded.

| papers | search projection | additional trigram index | build projection + trigram |
| ---: | ---: | ---: | ---: |
| 145 | 164 KiB | 192 KiB | 9.6 ms |
| 1,450 | 1,608 KiB | 1,516 KiB | 63.8 ms |
| 14,500 | 16,228 KiB | 14,972 KiB | 660.0 ms |

## decision boundary

Keep the current deployed search unchanged. For a future SQLite-backed search, the literal substring scan is a valid baseline and the trigram approach is an optional, tested candidate for longer searches. At the current corpus size the latency gains are small; at larger sizes the trigram index improves median timing but the mixed p95 is higher than the JavaScript baseline. Building and maintaining an additional index requires storage and a synchronization strategy. Before adopting a persistent index, verify that the selected WASM or server runtime supports FTS5 and the trigram tokenizer, determine how writes refresh search values, and measure loading plus rendering in the target environment. Playwright remains relevant after connecting database retrieval to the actual website.
