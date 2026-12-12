import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

data_path = Path('data/research_literature.json')
blocked_hosts = {'chatgpt.com', 'www.chatgpt.com', 'localhost'}


def normalize_title(title):
    title = (title or '').lower()
    return re.sub(r'[^a-z0-9]+', ' ', title).strip()


def iter_urls(value, path='root'):
    if isinstance(value, dict):
        for key, item in value.items():
            yield from iter_urls(item, f'{path}.{key}')
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from iter_urls(item, f'{path}[{index}]')
    elif isinstance(value, str):
        lowered = value.lower()
        if lowered.startswith(('http://', 'https://', 'sandbox:', 'file://')):
            yield path, value


def validate_url(path, url):
    if url.startswith(('sandbox:', 'file://')):
        return f'{path}: internal URL is not allowed: {url}'

    parsed = urlparse(url)
    host = (parsed.hostname or '').lower()
    if host in blocked_hosts or host.endswith('.chatgpt.com'):
        return f'{path}: blocked host: {url}'
    return None


def find_duplicates(papers, key_fn):
    seen = {}
    duplicates = []
    for paper in papers:
        key = key_fn(paper)
        if not key:
            continue
        if key in seen:
            duplicates.append((key, seen[key], paper.get('id')))
        else:
            seen[key] = paper.get('id')
    return duplicates


def validate_database(data):
    errors = []
    papers = data.get('papers')
    if not isinstance(papers, list):
        return ['top-level `papers` must be a list']

    required_fields = {'id', 'title', 'authors', 'year', 'identifiers', 'urls'}
    for index, paper in enumerate(papers):
        missing = sorted(required_fields - set(paper))
        if missing:
            errors.append(f'papers[{index}] missing fields: {", ".join(missing)}')

    duplicate_checks = {
        'paper id': lambda paper: paper.get('id'),
        'doi': lambda paper: (paper.get('identifiers') or {}).get('doi'),
        'title/year': lambda paper: (
            normalize_title(paper.get('title')),
            paper.get('year'),
        )
        if paper.get('title') and paper.get('year') is not None
        else None,
    }

    for label, key_fn in duplicate_checks.items():
        for key, first_id, second_id in find_duplicates(papers, key_fn):
            errors.append(
                f'duplicate {label} {key!r}: {first_id!r} and {second_id!r}'
            )

    for path, url in iter_urls(data):
        error = validate_url(path, url)
        if error:
            errors.append(error)

    return errors


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else data_path
    with path.open('r', encoding='utf-8') as file:
        data = json.load(file)

    errors = validate_database(data)
    if errors:
        print(f'{path}: validation failed with {len(errors)} issue(s)')
        for error in errors:
            print(f'- {error}')
        raise SystemExit(1)

    print(f'{path}: valid ({len(data["papers"])} papers)')


if __name__ == '__main__':
    main()
