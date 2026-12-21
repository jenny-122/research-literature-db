import argparse
import json
import sqlite3
from pathlib import Path

from literature_common import PAPERS_PATH
from validate_literature import validate_database

SCHEMA_PATH = Path(__file__).resolve().parents[1] / 'database' / 'schema.sql'
DATABASE_PATH = PAPERS_PATH.with_suffix('.db')
PAPER_COLUMNS = (
    'id', 'title', 'year', 'venue', 'publication_status', 'abstract', 'summary',
)
IDENTIFIER_COLUMNS = ('doi', 'anthology_id', 'arxiv_id')
URL_FIELDS = ('primary', 'pdf', 'code', 'data')
RELATIONS = (
    ('authors', 'authors', 'name', 'paper_authors', 'author_name'),
    ('tags', 'tags', 'label', 'paper_tags', 'tag'),
    ('research_areas', 'research_areas', 'label', 'paper_research_areas', 'research_area'),
)


def check_fields(record, fields, name):
    if set(record) != set(fields):
        raise ValueError(f'{name}: unexpected or missing fields: {sorted(set(record) ^ set(fields))}')


def insert_ordered(connection, table, column, paper_id, values):
    connection.executemany(
        f'INSERT INTO {table} (paper_id, position, {column}) VALUES (?, ?, ?)',
        ((paper_id, index, value) for index, value in enumerate(values)),
    )


def insert_paper(connection, paper, position):
    paper_id = paper['id']
    check_fields(paper, (*PAPER_COLUMNS, 'identifiers', 'urls', 'authors', 'tags',
                         'research_areas', 'collections', 'source_contexts',
                         'research_notes', 'analysis_records'), paper_id)
    identifiers, urls = paper['identifiers'], paper['urls']
    check_fields(identifiers, (*IDENTIFIER_COLUMNS, 'source_ids'), f'{paper_id}.identifiers')
    check_fields(urls, (*URL_FIELDS, 'other'), f'{paper_id}.urls')

    columns = ('position', *PAPER_COLUMNS, *IDENTIFIER_COLUMNS,
               *(f'{field}_url' for field in URL_FIELDS))
    values = (position, *(paper[field] for field in PAPER_COLUMNS),
              *(identifiers[field] for field in IDENTIFIER_COLUMNS),
              *(urls[field] for field in URL_FIELDS))
    connection.execute(
        f'INSERT INTO papers ({", ".join(columns)}) VALUES ({", ".join("?" for _ in columns)})',
        values,
    )

    for field, table, key, junction, column in RELATIONS:
        connection.executemany(
            f'INSERT INTO {table} ({key}) VALUES (?) ON CONFLICT DO NOTHING',
            ((value,) for value in paper[field]),
        )
        insert_ordered(connection, junction, column, paper_id, paper[field])

    insert_ordered(connection, 'paper_collections', 'collection_id', paper_id, paper['collections'])
    insert_ordered(connection, 'paper_other_urls', 'url', paper_id, urls['other'])
    for table, records in (
        ('paper_source_ids', identifiers['source_ids']),
        ('source_contexts', paper['source_contexts']),
        ('analysis_records', paper['analysis_records']),
    ):
        insert_ordered(connection, table, 'payload', paper_id, map(json.dumps, records))

    for category, notes in paper['research_notes'].items():
        connection.executemany(
            'INSERT INTO research_notes VALUES (?, ?, ?, ?)',
            ((paper_id, category, index, note) for index, note in enumerate(notes)),
        )


def migrate(source, output):
    data = json.loads(source.read_text(encoding='utf-8'))
    errors = validate_database(data)
    if errors:
        raise ValueError('\n'.join(errors))

    # reserve a new file; never overwrite a database that may contain newer edits
    output.touch(exist_ok=False)
    try:
        connection = sqlite3.connect(output)
        try:
            connection.executescript(SCHEMA_PATH.read_text(encoding='utf-8'))
            with connection:
                connection.executemany(
                    'INSERT INTO database_metadata VALUES (?, ?)',
                    ((key, json.dumps(value)) for key, value in data.items()
                     if key not in ('papers', 'collections')),
                )
                connection.executemany(
                    'INSERT INTO collections VALUES (?, ?)',
                    ((key, json.dumps(value)) for key, value in data['collections'].items()),
                )
                for position, paper in enumerate(data['papers']):
                    insert_paper(connection, paper, position)
                if connection.execute('PRAGMA foreign_key_check').fetchall():
                    raise ValueError('foreign key check failed')
                if connection.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                    raise ValueError('integrity check failed')
        finally:
            connection.close()
    except BaseException:
        output.unlink()
        raise
    return len(data['papers'])


def main():
    parser = argparse.ArgumentParser(description='create a SQLite database from the literature JSON')
    parser.add_argument('--source', type=Path, default=PAPERS_PATH)
    parser.add_argument('--output', type=Path, default=DATABASE_PATH)
    args = parser.parse_args()
    count = migrate(args.source, args.output)
    print(f'{args.output}: created ({count} papers)')


if __name__ == '__main__':
    main()
