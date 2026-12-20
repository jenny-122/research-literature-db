import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

from build_literature_db import CanonicalDB, clean_public_url, normalize_doi
from literature_common import normalize_title
from validate_literature import validate_database, validate_url


class LiteratureTests(unittest.TestCase):
    def test_title_normalization(self):
        self.assertEqual(normalize_title('A—Graph’s (Approach)!'), 'a graph s approach')
        self.assertEqual(normalize_title(None), '')

    def test_url_policy(self):
        public = 'https://example.org/paper'
        self.assertEqual(clean_public_url(public), public)
        self.assertIsNone(validate_url('paper', public))
        for url in (
            'https://chatgpt.com/c/example', 'https://files.chatgpt.com/a',
            'http://localhost/a', 'file:///tmp/paper', 'sandbox:/paper.pdf',
        ):
            self.assertIsNone(clean_public_url(url))
            self.assertIsNotNone(validate_url('paper', url))

    def test_doi_deduplication_and_url_mapping(self):
        self.assertEqual(normalize_doi('https://doi.org/10.1234/ABC/'), '10.1234/abc')
        db = CanonicalDB()
        record = db.get_or_create({
            'title': 'Graph representations',
            'year': 2026,
            'authors': ['Test Author'],
            'doi': 'https://doi.org/10.1234/ABC',
            'url': 'https://example.org/paper',
            'links': {'paper': 'https://example.org/alternate', 'pdf': 'https://example.org/paper.pdf'},
        })
        self.assertEqual(record['id'], 'author2026-graph-representations')
        self.assertEqual(record['urls']['primary'], 'https://example.org/paper')
        self.assertEqual(record['urls']['pdf'], 'https://example.org/paper.pdf')
        self.assertIs(record, db.get_or_create({'title': 'Other title', 'doi': '10.1234/abc'}))
        self.assertEqual(validate_database({'papers': db.records}), [])

    def test_annotation_defaults_are_independent(self):
        db = CanonicalDB()
        first = db.get_or_create({'title': 'First'})
        second = db.get_or_create({'title': 'Second'})
        db.add_annotation(first, 'relevance', 'example.json', 'note')
        self.assertEqual(second['annotations']['relevance'], [])
        self.assertEqual(list(first['annotations']), [
            'relevance', 'novelty', 'why_read', 'boundaries', 'ideas_to_try',
            'transfer_limits', 'representation_notes', 'limitations', 'other',
        ])


if __name__ == '__main__':
    unittest.main()
