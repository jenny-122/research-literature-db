# Development Notes

This folder preserves the reasoning behind meaningful changes to `research-literature-db`.

These notes are not intended to mirror the commit history. A new note is useful when a change affects how the project is structured, how the data is represented, or what role a tool is expected to play.

Good reasons to add a note include:

- changing the canonical data model;
- introducing or replacing a retrieval or analytics layer;
- changing how the site is built or deployed;
- separating responsibilities between JSON, SQLite, DuckDB, or another database;
- making a design decision that would be difficult to reconstruct from the final code alone.

Routine bug fixes, metadata corrections, and small interface changes can stay in commit history unless they reveal a larger design decision.

File names use a date plus a short description so the notes remain easy to scan chronologically.

## Notes

- [2026-12-12: From duplicated literature files to one canonical paper record](./2026-12-12-canonical-literature-records.md)
