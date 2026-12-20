import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

from literature_common import normalize_title
from validate_literature import validate_database, validate_url


def paper(**fields):
    return {
        'id': 'paper-1',
        'title': 'Graph representations',
        'authors': ['Test Author'],
        'year': 2026,
        'identifiers': {'doi': '10.1234/abc'},
        'urls': {'primary': 'https://example.org/paper'},
        **fields,
    }


class LiteratureTests(unittest.TestCase):
    def test_title_normalization(self):
        self.assertEqual(normalize_title('A—Graph’s (Approach)!'), 'a graph s approach')
        self.assertEqual(normalize_title(None), '')

    def test_url_policy(self):
        self.assertIsNone(validate_url('paper', 'https://example.org/paper'))
        for url in (
            'https://chatgpt.com/c/example', 'https://files.chatgpt.com/a',
            'http://localhost/a', 'file:///tmp/paper', 'sandbox:/paper.pdf',
        ):
            self.assertIsNotNone(validate_url('paper', url))

    def test_valid_papers(self):
        first = paper(identifiers={'doi': None})
        second = paper(id='paper-2', title='Other title', identifiers={'doi': None})
        self.assertEqual(validate_database({'papers': [first, second]}), [])

    def test_duplicate_identifiers(self):
        first = paper()
        second = paper(title='Other title')
        errors = validate_database({'papers': [first, second]})
        self.assertTrue(any('duplicate paper id' in error for error in errors))
        self.assertTrue(any('duplicate doi' in error for error in errors))

    def test_duplicate_title_and_year(self):
        first = paper()
        second = paper(id='paper-2', title='GRAPH—representations!', identifiers={'doi': None})
        errors = validate_database({'papers': [first, second]})
        self.assertTrue(any('duplicate title/year' in error for error in errors))

    def test_missing_required_fields(self):
        record = paper()
        del record['authors']
        self.assertIn('papers[0] missing fields: authors', validate_database({'papers': [record]}))

    def test_nested_url_policy(self):
        record = paper(urls={'other': ['sandbox:/paper.pdf']})
        errors = validate_database({'papers': [record]})
        self.assertTrue(any('root.papers[0].urls.other[0]' in error for error in errors))

    def test_papers_must_be_a_list(self):
        self.assertEqual(validate_database({}), ['top-level `papers` must be a list'])


if __name__ == '__main__':
    unittest.main()
