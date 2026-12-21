import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

from literature_common import PAPERS_PATH, is_blocked_host, normalize_title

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
    if is_blocked_host(host):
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


def validate_text_list(path, values, label=False):
    if not isinstance(values, list):
        return [f'{path} must be a list']

    errors = []
    seen = set()
    for index, value in enumerate(values):
        if not isinstance(value, str) or not value.strip():
            errors.append(f'{path}[{index}] must be a nonempty string')
            continue
        if label and value != ' '.join(value.lower().split()):
            errors.append(f'{path}[{index}] must be a normalized lowercase label')
        if value in seen:
            errors.append(f'{path}[{index}] duplicate value: {value!r}')
        seen.add(value)
    return errors


def validate_research_metadata(path, paper):
    errors = []
    for field in ('tags', 'research_areas'):
        errors.extend(validate_text_list(f'{path}.{field}', paper.get(field), label=True))

    areas = paper.get('research_areas')
    if isinstance(areas, list):
        for index, area in enumerate(areas):
            if isinstance(area, str) and not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', area):
                errors.append(f'{path}.research_areas[{index}] must be a hyphenated label')

    notes = paper.get('research_notes')
    note_fields = ('relevance', 'limitations', 'ideas')
    if not isinstance(notes, dict) or set(notes) != set(note_fields):
        errors.append(f'{path}.research_notes must contain relevance, limitations, and ideas')
    else:
        for field in note_fields:
            errors.extend(validate_text_list(f'{path}.research_notes.{field}', notes[field]))

    if not isinstance(paper.get('analysis_records'), list):
        errors.append(f'{path}.analysis_records must be a list')
    if 'annotations' in paper:
        errors.append(f'{path}.annotations is retired; use research_notes')
    return errors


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
        errors.extend(validate_research_metadata(f'papers[{index}]', paper))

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
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else PAPERS_PATH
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
