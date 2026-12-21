import json
import shutil
import sqlite3
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

from migrate import migrate

try:
    import duckdb
except ImportError:
    duckdb = None

SOURCE = Path(__file__).resolve().parents[1] / 'data' / 'papers.json'


def ordered_values(connection, paper_id, table, column):
    return [row[0] for row in connection.execute(
        f'SELECT {column} FROM {table} WHERE paper_id = ? ORDER BY position',
        (paper_id,),
    )]


def read_back(connection):
    connection.row_factory = sqlite3.Row
    data = {key: json.loads(value) for key, value in connection.execute(
        'SELECT key, value FROM database_metadata'
    )}
    data['collections'] = {key: json.loads(value) for key, value in connection.execute(
        'SELECT id, metadata FROM collections'
    )}
    data['papers'] = []
    for row in connection.execute('SELECT * FROM papers ORDER BY position'):
        paper_id = row['id']

        def values(table, column):
            return ordered_values(connection, paper_id, table, column)

        paper = {key: row[key] for key in (
            'id', 'title', 'year', 'venue', 'publication_status', 'abstract', 'summary',
        )}
        paper['authors'] = values('paper_authors', 'author_name')
        paper['identifiers'] = {key: row[key] for key in ('doi', 'anthology_id', 'arxiv_id')}
        paper['identifiers']['source_ids'] = list(map(json.loads, values('paper_source_ids', 'payload')))
        paper['urls'] = {key: row[f'{key}_url'] for key in ('primary', 'pdf', 'code', 'data')}
        paper['urls']['other'] = values('paper_other_urls', 'url')
        paper['tags'] = values('paper_tags', 'tag')
        paper['research_areas'] = values('paper_research_areas', 'research_area')
        paper['collections'] = values('paper_collections', 'collection_id')
        paper['source_contexts'] = list(map(json.loads, values('source_contexts', 'payload')))
        paper['analysis_records'] = list(map(json.loads, values('analysis_records', 'payload')))
        paper['research_notes'] = {
            category: [note for note, in connection.execute(
                'SELECT note FROM research_notes WHERE paper_id = ? AND category = ? ORDER BY position',
                (paper_id, category),
            )]
            for category in ('relevance', 'limitations', 'ideas')
        }
        data['papers'].append(paper)
    return data


class DatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.directory.cleanup)
        cls.output = Path(cls.directory.name) / 'papers.db'
        cls.source = json.loads(SOURCE.read_text(encoding='utf-8'))
        migrate(SOURCE, cls.output)

    def test_exact_metadata_roundtrip(self):
        with closing(sqlite3.connect(self.output)) as connection:
            self.assertEqual(read_back(connection), self.source)

    def test_integrity(self):
        with closing(sqlite3.connect(self.output)) as connection:
            self.assertEqual(connection.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
            self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_relational_filters(self):
        papers = self.source['papers']
        with closing(sqlite3.connect(self.output)) as connection:
            for field in ('year', 'venue'):
                value = next(paper[field] for paper in papers if paper[field] is not None)
                rows = connection.execute(
                    f'SELECT id FROM papers WHERE {field} = ? ORDER BY position', (value,)
                ).fetchall()
                self.assertEqual(rows, [(p['id'],) for p in papers if p[field] == value])

            for field in ('doi', 'arxiv_id', 'anthology_id'):
                value = next(p['identifiers'][field] for p in papers if p['identifiers'][field])
                rows = connection.execute(
                    f'SELECT id FROM papers WHERE {field} = ? ORDER BY position', (value,)
                ).fetchall()
                self.assertEqual(rows, [(p['id'],) for p in papers if p['identifiers'][field] == value])

            for field, table, column in (
                ('authors', 'paper_authors', 'author_name'),
                ('tags', 'paper_tags', 'tag'),
                ('research_areas', 'paper_research_areas', 'research_area'),
                ('collections', 'paper_collections', 'collection_id'),
            ):
                value = next(p[field][0] for p in papers if p[field])
                rows = connection.execute(
                    f'SELECT DISTINCT p.id FROM {table} j '
                    f'JOIN papers p ON p.id = j.paper_id WHERE j.{column} = ? ORDER BY p.position',
                    (value,),
                ).fetchall()
                self.assertEqual(rows, [(p['id'],) for p in papers if value in p[field]])

            sample = next(p for p in papers if p['tags'] and p['research_areas'])
            tag, area = sample['tags'][0], sample['research_areas'][0]
            rows = connection.execute(
                'SELECT p.id FROM paper_tags t JOIN papers p ON p.id = t.paper_id '
                'JOIN paper_research_areas r ON r.paper_id = p.id '
                'WHERE t.tag = ? AND r.research_area = ? ORDER BY p.position',
                (tag, area),
            ).fetchall()
            self.assertEqual(rows, [(p['id'],) for p in papers
                                    if tag in p['tags'] and area in p['research_areas']])

    def test_paper_lookup_indexes(self):
        with closing(sqlite3.connect(self.output)) as connection:
            indexes = {row[1] for row in connection.execute('PRAGMA index_list(papers)')}
            self.assertTrue({
                'papers_year_position', 'papers_venue_position',
                'papers_arxiv_id', 'papers_anthology_id',
            }.issubset(indexes))

    @unittest.skipIf(duckdb is None, 'install DuckDB to run integration tests')
    def test_duckdb_relational_analytics(self):
        papers = self.source['papers']
        path = self.output.as_posix().replace("'", "''")
        with duckdb.connect() as connection:
            connection.execute(f"ATTACH '{path}' AS literature (TYPE SQLITE, READ_ONLY)")
            for sql, expected in (
                ('SELECT year, count(*) FROM literature.papers GROUP BY year',
                 Counter(p['year'] for p in papers)),
                ('SELECT tag, count(*) FROM literature.paper_tags GROUP BY tag',
                 Counter(tag for p in papers for tag in p['tags'])),
                ('SELECT research_area, count(*) FROM literature.paper_research_areas GROUP BY research_area',
                 Counter(area for p in papers for area in p['research_areas'])),
            ):
                self.assertEqual(dict(connection.execute(sql).fetchall()), expected)
            rows = connection.execute(
                'SELECT t.tag, r.research_area, count(*) '
                'FROM literature.paper_tags t JOIN literature.paper_research_areas r '
                'ON t.paper_id = r.paper_id GROUP BY t.tag, r.research_area'
            ).fetchall()
            self.assertEqual({(tag, area): count for tag, area, count in rows}, Counter(
                (tag, area) for p in papers for tag in p['tags'] for area in p['research_areas']
            ))
            count, = connection.execute(
                'SELECT count(*) FROM literature.papers p LEFT JOIN literature.paper_tags t '
                'ON t.paper_id = p.id WHERE t.paper_id IS NULL'
            ).fetchone()
            self.assertEqual(count, sum(not p['tags'] for p in papers))

    def test_does_not_overwrite(self):
        original = self.output.read_bytes()
        with self.assertRaises(FileExistsError):
            migrate(SOURCE, self.output)
        self.assertEqual(self.output.read_bytes(), original)

    def test_rejects_unknown_fields_without_leaving_database(self):
        source = json.loads(SOURCE.read_text(encoding='utf-8'))
        source['papers'][0]['new_field'] = 'must not be silently dropped'
        source_path = Path(self.directory.name) / 'changed.json'
        output_path = Path(self.directory.name) / 'rejected.db'
        source_path.write_text(json.dumps(source), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'new_field'):
            migrate(source_path, output_path)
        self.assertFalse(output_path.exists())

    def test_constraints(self):
        copy = Path(self.directory.name) / 'constraints.db'
        shutil.copyfile(self.output, copy)
        paper_id = self.source['papers'][0]['id']
        with closing(sqlite3.connect(copy)) as connection:
            connection.execute('PRAGMA foreign_keys = ON')
            connection.execute('INSERT OR IGNORE INTO tags VALUES (?)', ('test tag',))
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute('INSERT INTO paper_tags VALUES (?, ?, ?)', (
                    'missing-paper', 0, 'test tag',
                ))
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute('INSERT INTO research_notes VALUES (?, ?, ?, ?)', (
                    paper_id, 'unknown', 0, 'note',
                ))
            connection.execute('DELETE FROM papers WHERE id = ?', (paper_id,))
            self.assertEqual(ordered_values(connection, paper_id, 'paper_authors', 'author_name'), [])
            self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])

    @unittest.skipIf(duckdb is None, 'install DuckDB to run integration tests')
    def test_duckdb_retrieval_and_analysis(self):
        with duckdb.connect() as connection:
            path = self.output.as_posix().replace("'", "''")
            connection.execute(f"ATTACH '{path}' AS literature (TYPE SQLITE, READ_ONLY)")
            rows = connection.execute('SELECT id, title FROM literature.papers ORDER BY position').fetchall()
            self.assertEqual(rows, [(paper['id'], paper['title']) for paper in self.source['papers']])
            counts = connection.execute(
                'SELECT p.year, count(*) FROM literature.papers p GROUP BY p.year ORDER BY p.year'
            ).fetchall()
            self.assertEqual(sum(count for _, count in counts), len(self.source['papers']))
            rows = connection.execute(
                'SELECT p.id, pt.tag FROM literature.papers p '
                'JOIN literature.paper_tags pt ON p.id = pt.paper_id '
                'ORDER BY p.position, pt.position'
            ).fetchall()
            self.assertEqual(rows, [(paper['id'], tag) for paper in self.source['papers'] for tag in paper['tags']])
            rows = connection.execute(
                "SELECT json_extract_string(payload, '$.schema') FROM literature.analysis_records"
            ).fetchall()
            self.assertCountEqual(rows, [(record['schema'],) for paper in self.source['papers']
                                        for record in paper['analysis_records']])
            for statement in (
                "UPDATE literature.papers SET title = 'changed'",
                "DELETE FROM literature.papers",
                "INSERT INTO literature.papers (id, position, title, year) "
                "VALUES ('test-new', 999, 'test paper', 2026)",
            ):
                with self.assertRaises(duckdb.Error):
                    connection.execute(statement)

    def test_sqlite_rolls_back_invalid_related_write(self):
        copy = Path(self.directory.name) / 'rollback.db'
        shutil.copyfile(self.output, copy)
        with closing(sqlite3.connect(copy)) as connection:
            connection.execute('PRAGMA foreign_keys = ON')
            with self.assertRaises(sqlite3.IntegrityError):
                with connection:
                    connection.execute(
                        'INSERT INTO papers (id, position, title, year) VALUES (?, ?, ?, ?)',
                        ('test-new', len(self.source['papers']), 'test paper', 2026),
                    )
                    connection.execute(
                        'INSERT INTO paper_tags VALUES (?, ?, ?)',
                        ('test-new', 0, 'missing-test-tag'),
                    )
            self.assertEqual(read_back(connection), self.source)
            self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])

    @unittest.skipIf(duckdb is None, 'install DuckDB to run integration tests')
    def test_sqlite_write_visible_to_read_only_duckdb(self):
        copy = Path(self.directory.name) / 'writable.db'
        shutil.copyfile(self.output, copy)
        paper_id = self.source['papers'][0]['id']
        with closing(sqlite3.connect(copy)) as connection:
            connection.execute('PRAGMA foreign_keys = ON')
            with connection:
                connection.execute('UPDATE papers SET title = ? WHERE id = ?', ('test update', paper_id))
                connection.execute(
                    'INSERT INTO papers (id, position, title, year) VALUES (?, ?, ?, ?)',
                    ('test-new', len(self.source['papers']), 'test paper', 2026),
                )
                connection.execute('INSERT OR IGNORE INTO tags VALUES (?)', ('test tag',))
                connection.execute('INSERT INTO paper_tags VALUES (?, ?, ?)', ('test-new', 0, 'test tag'))
            self.assertEqual(connection.execute('PRAGMA foreign_key_check').fetchall(), [])
            self.assertEqual(connection.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
        with duckdb.connect() as connection:
            path = copy.as_posix().replace("'", "''")
            connection.execute(f"ATTACH '{path}' AS literature (TYPE SQLITE, READ_ONLY)")
            row = connection.execute(
                'SELECT title FROM literature.papers WHERE id = ?', (paper_id,)
            ).fetchone()
            self.assertEqual(row, ('test update',))
            row = connection.execute(
                'SELECT p.title, pt.tag FROM literature.papers p '
                'JOIN literature.paper_tags pt ON p.id = pt.paper_id WHERE p.id = ?',
                ('test-new',),
            ).fetchone()
            self.assertEqual(row, ('test paper', 'test tag'))


if __name__ == '__main__':
    unittest.main()
