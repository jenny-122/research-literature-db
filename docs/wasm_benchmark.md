# browser WASM experiment

This experiment benchmarks the relational SQLite database in a real headless Chromium browser before website integration. The existing JavaScript substring search remains the control group. FTS5 is deliberately excluded.

## reproducibility

The benchmark uses the repo's existing Node tooling to bundle the original search function and DuckDB browser client. All candidate runtime packages and browser tooling are optional experiment dependencies, outside the repository; `package.json` is unchanged.

```bash
mkdir -p /tmp/literature-wasm-benchmark
cd /tmp/literature-wasm-benchmark
npm init -y
npm install sql.js@1.17.0 @sqlite.org/sqlite-wasm@3.55.0-build1 \
  @duckdb/duckdb-wasm@1.33.1-dev57.0 @sparticuz/chromium@158.0.1
node --input-type=module -e "import chromium from '@sparticuz/chromium'; console.log(await chromium.executablePath())"
```

From the literature repository root (with Playwright for Python available, Node 24, and the generated database):

```bash
python scripts/benchmark_wasm.py \
  --modules /tmp/literature-wasm-benchmark/node_modules \
  --chromium /tmp/chromium --copies 1 10 100 --rounds 5
```

Use the browser path printed by the first command if it differs. An existing Playwright Chromium installation can also be used. The runner serves a disposable local static test site and database copies, reports one JSON object per engine and corpus size, and cleans up the temporary files. Errors are reported per candidate. It does not change the deployed application, install dependencies into it, or modify the primary database.

## experimental conditions

- Chromium 158.0.8127.0, headless Linux, local HTTP, fresh browser contexts, no cross-origin isolation; no mobile or production-network measurement.
- Actual 145-paper corpus and synthetic repetitions of 1,450 and 14,500 (unique synthetic ids and positions, null DOI for duplicated records); the synthetic files preserve the other relational data. These are not new or independently sampled papers.
- SQLite engines open entire read-only database snapshots in memory. sql.js operates on an isolated in-memory copy; official SQLite uses read-only deserialization. Searches use ordered relational fields (title, authors, venue, tags) and literal substring matching through a JavaScript lowercase function registered with SQLite. There is a per-value JavaScript/WASM crossing; this implementation was deliberately fidelity-first, not optimized.
- Each candidate checks the ten representative queries against the real existing search function for id order and match labels and values before timing five rounds. It also checks publication-year aggregation results. JSON loaded for reference checks is excluded from engine setup timing but contributes to the browser's memory footprint.
- Startup is one local observation per engine/size, including sequential runtime initialization, dataset fetch, and database open (or JSON fetch/parse) but not full page rendering, reference loading, or search. Do not interpret startup as a production network latency benchmark.
- The JS control uses compact JSON generated for the experiment, not a generated JSON export proposed for the application. This is a more compact wire representation than the current pretty-printed source.
- No FTS indexes, server/API, full-record hydration, or layout rendering.

## dataset sizes

| paper records | compact JSON bytes | SQLite bytes |
| ---: | ---: | ---: |
| 145 | 286,860 | 872,448 |
| 1,450 | 2,877,627 | 7,049,216 |
| 14,500 | 28,798,347 | 67,637,248 |

Raw engine asset sizes (not compressed network sizes): sql.js browser JS + WASM 750,424 bytes; official SQLite modules + WASM 1,594,114 bytes; DuckDB client bundle + EH worker + EH WASM 37,075,113 bytes, excluding the SQLite extension and any auxiliary runtime. Browser resource timing provides the main-thread resource sizes; the DuckDB WASM size is from the worker's selected local artifact.

## direct search results

One run, milliseconds. The median / p95 summarizes all ten query cases (including empty and short queries), five rounds per scale.

| papers | JavaScript median / p95 | sql.js median / p95 | official SQLite median / p95 |
| ---: | ---: | ---: | ---: |
| 145 | 0.2 / 0.7 | 2.9 / 6.9 | 10.3 / 20.4 |
| 1,450 | 1.1 / 3.2 | 35.8 / 65.9 | 72.6 / 142.8 |
| 14,500 | 18.5 / 24.7 | 275.1 / 724.5 | 686.4 / 1460.1 |

All ten parity queries passed for both SQLite runtimes at each tested size, including matching ordered original values. The aggregation checks also passed. In this implementation, repeated SQL substring scans plus JS normalization callbacks are considerably slower than the existing memory search.

| papers | JS cold fetch/parse (ms) | sql.js runtime + fetch + open (ms) | official SQLite runtime + fetch + open (ms) |
| ---: | ---: | ---: | ---: |
| 145 | 64.7 | 69.9 | 82.4 |
| 1,450 | 47.5 | 64.6 | 116.5 |
| 14,500 | 427.5 | 195.8 | 275.6 |

Local timing varies (especially startup). Official SQLite's WASM linear memory grew to 8,388,608; 12,124,160; and 98,828,288 bytes respectively after the benchmark. This does not include browser JS heap, buffers outside WASM, or worker memory. Neither sql.js nor DuckDB exposed equivalent figures in this harness; total process memory was not measured.

## SQLite-sourced search projection

A separate 145-paper follow-up tests retrieving searchable columns once from the SQLite database in paper/field/value order, then applying the same JavaScript search function to those values. It does not use JSON to populate the search projection.

| runtime | one-time projection (ms) | projected search median / p95 (ms) |
| --- | ---: | ---: |
| sql.js | 5.7 | 0.1 / 0.3 |
| official SQLite | 6.8 | 0.2 / 0.5 |

All ten parity queries passed. The projection retains the original four search fields, not the full paper display payload. Full record retrieval and frontend rendering remain untested. This avoids a repeated SQL scan per keystroke while preserving SQLite as the source; storage and in-memory copies remain a tradeoff. The larger-scale projection strategy has not been timed yet.

## DuckDB-WASM

The non-threaded EH worker starts in the static browser context. Direct read-only SQLite attachment first failed with a worker RangeError. An explicit `LOAD sqlite` attempt clarified the failing step: the browser could not retrieve `https://extensions.duckdb.org/v1.5.4/wasm_eh/sqlite_scanner.duckdb_extension.wasm` in the test environment. This does not establish that direct attachment will fail on GitHub Pages. Extension distribution and hosting must be verified before integration.

As a limited fallback, the harness retrieves the year column from the same SQLite snapshot using sql.js and transfers the results as in-memory CSV to DuckDB. No static JSON export is required for this path; JSON was used only to validate the answer. Year-count analysis matches the reference. The fallback setup includes SQLite initialization, re-fetch/open, projection, registration, and DuckDB import after the failed extension request. It does not measure direct SQLite attachment.

| papers | DuckDB runtime initialization (ms) | fallback setup (ms) | year aggregation median / p95 (ms) |
| ---: | ---: | ---: | ---: |
| 145 | 1086.6 | 190.7 | 1.9 / 3.2 |
| 1,450 | 1254.2 | 321.0 | 2.3 / 4.1 |
| 14,500 | 735.9 | 564.1 | 3.1 / 5.3 |

Full relational analytics and direct SQLite access remain unverified. No SQLite write is made through DuckDB.

## decision boundary

SQLite WASM retrieval is feasible in the tested Chromium environment. The repeated direct-query approach is slower for this particular search design; retrieving a small search projection once is a promising alternative for preserving the existing instantaneous search experience. No decision between WASM and REST API has been finalized. Before public integration, test loading on an actual host and mobile devices, full paper retrieval, memory across engines, extension availability, and comparable API latency. Do not add DuckDB's large asset to the default page load unless analytical functionality warrants it. The frontend and persistent schema remain unchanged.

Official documentation: [sql.js](https://github.com/sql-js/sql.js), [SQLite WASM](https://sqlite.org/wasm/doc/trunk/index.md), [DuckDB WASM initialization](https://duckdb.org/docs/current/clients/wasm/instantiation), [DuckDB WASM extensions](https://duckdb.org/docs/api/wasm/extensions).

## extended sql.js projection benchmark

A follow-up isolated the chosen sql.js path, skipping the repeated direct SQL search:

```bash
python scripts/benchmark_wasm.py \
  --modules /tmp/literature-wasm-benchmark/node_modules \
  --chromium /tmp/chromium --copies 1 10 100 --rounds 5 \
  --engines javascript sqljs-projection
```

| papers | JS control median / p95 (ms) | sql.js open (runtime + fetch + open, ms) | one-time search projection (ms) | projected search median / p95 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 145 | 0.1 / 0.6 | 45.2 | 26.2 | 0.2 / 0.5 |
| 1,450 | 1.0 / 4.8 | 73.9 | 72.4 | 1.2 / 2.6 |
| 14,500 | 16.9 / 29.7 | 237.9 | 907.4 | 13.3 / 29.3 |

All ten parity cases and the year aggregation passed at each size. The initial projection grows with corpus size; the largest synthetic database is about 67.6 MB before compression. These timings cover the four search fields, not full paper hydration, page rendering, mobile devices, or real-world network conditions. The difference between the two in-memory search timings is run-to-run variation, not evidence that SQLite speeds up JavaScript filtering.

Decision: use sql.js to read SQLite and JavaScript for interactive substring search. Defer REST API, direct DuckDB WASM attachment and browser writes. DuckDB analytics may later receive selected data from SQLite on demand.

## integrated full-record retrieval

The same projection-only command now also times the actual `readPapers` function used by the website. It reconstructs full records, including notes and analysis metadata, rather than just the four search fields.

| papers | sql.js open (runtime + fetch + open, ms) | full record retrieval (ms) | full-record JS search median / p95 (ms) |
| ---: | ---: | ---: | ---: |
| 145 | 46.7 | 20.8 | 0.1 / 0.5 |
| 1,450 | 93.6 | 107.3 | 0.9 / 4.5 |
| 14,500 | 263.9 | 1,141.5 | 19.6 / 36.3 |

The ten search parity cases passed at each scale. Full metadata equality is separately verified against the actual 145-paper source in the Node test. The full-record timings are measured after the small projection in the harness, so they are not a cold end-to-end page load. At 14,500 papers the local fetch and reconstruction costs are substantial; there is no claim that rendering all 14,500 entries or downloading that database on mobile is fast. The built site smoke test verifies the current 145-paper dataset in headless Chromium at four viewport sizes and under a project subpath, with external fonts blocked during the test.


## integrated DuckDB analytics

The feature branch now transfers selected relational metadata from sql.js-derived records to an in-memory DuckDB worker without using the SQLite extension. The production build emits the EH and MVP fallback runtime assets; an individual browser downloads only its selected bundle. In the observed build the EH JavaScript chunk, worker, and WASM total approximately 36.9 MB uncompressed (MVP approximately 42.4 MB); actual transferred bytes depend on hosting compression and caching.

The Playwright production-subpath smoke tests verify publication-year counts and top ten tag/research-area pairs against the complete 145-paper source. They test the default preload mode with the panel initially closed, persisted on-demand mode with no DuckDB request before opening the panel, and switching back to preload. A deliberately blocked analytics module confirms that search continues to work. Chromium is headless on local HTTP with external requests blocked. No actual mobile or GitHub Pages deployment, cross-browser compatibility, broad analytics benchmark, or validated tag quality is claimed.
