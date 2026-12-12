import argparse
import json
import re
from copy import deepcopy
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

def parse_args():
    parser = argparse.ArgumentParser(
        description='Rebuild the canonical literature database from legacy JSON sources.'
    )
    parser.add_argument(
        '--input-dir',
        type=Path,
        required=True,
        help='Directory containing the legacy JSON source files.',
    )
    parser.add_argument(
        '--output',
        type=Path,
        default=Path('data/research_literature.json'),
        help='Canonical JSON output path.',
    )
    parser.add_argument(
        '--report',
        type=Path,
        default=Path('reports/migration_report.json'),
        help='Migration report output path.',
    )
    return parser.parse_args()

def load_json(input_dir, name):
    path = input_dir / name
    if not path.exists():
        raise FileNotFoundError(f'Missing legacy source: {path}')
    with path.open('r', encoding='utf-8') as file:
        return json.load(file)

def normalize_title(s):
    s = (s or '').lower()
    s = s.replace('–', '-').replace('—', '-').replace('’', "'")
    return re.sub('[^a-z0-9]+', ' ', s).strip()

def normalize_doi(s):
    if not s:
        return None
    s = s.strip()
    s = re.sub('^https?://(dx\\.)?doi\\.org/', '', s, flags=re.I)
    return s.lower().rstrip('/') if s.startswith('10.') else None

def clean_public_url(url):
    if not url or not isinstance(url, str):
        return None
    url = url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in {'http', 'https'}:
        return None
    host = (parsed.hostname or '').lower()
    blocked_hosts = {'chatgpt.com', 'www.chatgpt.com', 'localhost'}
    if host in blocked_hosts or host.endswith('.chatgpt.com'):
        return None
    return url

def slugify(s):
    s = normalize_title(s)
    return re.sub('\\s+', '-', s)[:80].strip('-')

def unique(seq):
    out = []
    seen = set()
    for x in seq:
        key = json.dumps(x, sort_keys=True, ensure_ascii=False) if isinstance(x, (dict, list)) else str(x)
        if key not in seen:
            seen.add(key)
            out.append(x)
    return out

class CanonicalDB:

    def __init__(self):
        self.records = []
        self.by_title_year = {}
        self.by_title = {}
        self.by_doi = {}
        self.by_url = {}
        self.used_ids = set()

    def _new_id(self, p, preferred_id=None):
        candidates = []
        if (
            isinstance(preferred_id, str)
            and preferred_id.strip()
            and not preferred_id.strip().isdigit()
            and len(preferred_id.strip()) >= 4
        ):
            candidates.append(preferred_id.strip())
        year = p.get('year')
        authors = p.get('authors') or []
        if year and authors:
            surname = re.split('\\s+', authors[0].strip())[-1].lower()
            candidates.append(f"{surname}{year}-{slugify(p.get('title', ''))[:45]}")
        if year:
            candidates.append(f"{year}-{slugify(p.get('title', ''))[:55]}")
        candidates.append(slugify(p.get('title', '')) or 'paper')
        for c in candidates:
            c = str(c)
            c = re.sub('[^a-zA-Z0-9_.-]+', '-', c).strip('-').lower()
            if c and c not in self.used_ids:
                self.used_ids.add(c)
                return c
        base = candidates[-1] or 'paper'
        i = 2
        while f'{base}-{i}' in self.used_ids:
            i += 1
        cid = f'{base}-{i}'
        self.used_ids.add(cid)
        return cid

    def find(self, p):
        doi = normalize_doi(p.get('doi') or p.get('paperId'))
        if doi and doi in self.by_doi:
            return self.by_doi[doi]
        urls = []
        for k in ['url', 'source_url', 'paper']:
            if isinstance(p.get(k), str):
                urls.append(clean_public_url(p[k]))
        links = p.get('links') or {}
        if isinstance(links, dict):
            for u in links.values():
                if isinstance(u, str):
                    urls.append(clean_public_url(u))
        for u in urls:
            if u and u in self.by_url:
                return self.by_url[u]
        nt = normalize_title(p.get('title', ''))
        y = p.get('year')
        if y is not None and (nt, y) in self.by_title_year:
            return self.by_title_year[nt, y]
        if y is None and nt in self.by_title and (len(self.by_title[nt]) == 1):
            return self.by_title[nt][0]
        return None

    def get_or_create(self, p, preferred_id=None):
        rec = self.find(p)
        if rec:
            return rec
        title = p.get('title') or p.get('paper', {}).get('title')
        if not title:
            return None
        rec = {
            'id': self._new_id(p, preferred_id),
            'title': title,
            'authors': list(p.get('authors') or []),
            'year': p.get('year'),
            'venue': p.get('venue') or p.get('conference'),
            'publication_status': p.get('publication_status'),
            'identifiers': {
                'doi': normalize_doi(p.get('doi') or p.get('paperId')),
                'anthology_id': p.get('anthology_id'),
                'arxiv_id': None,
                'source_ids': [],
            },
            'urls': {
                'primary': clean_public_url(p.get('url') or p.get('source_url')),
                'pdf': None,
                'code': None,
                'data': None,
                'other': [],
            },
            'abstract': p.get('abstract'),
            'summary': p.get('summary'),
            'tags': [],
            'related_projects': [],
            'collections': [],
            'source_contexts': [],
            'annotations': {
                'relevance': [],
                'novelty': [],
                'why_read': [],
                'boundaries': [],
                'ideas_to_try': [],
                'transfer_limits': [],
                'representation_notes': [],
                'limitations': [],
                'other': [],
            },
            'analysis_records': [],
        }
        links = p.get('links') or {}
        if isinstance(links, dict):
            rec['urls']['primary'] = rec['urls']['primary'] or clean_public_url(links.get('paper'))
            rec['urls']['pdf'] = clean_public_url(links.get('pdf'))
            rec['urls']['code'] = clean_public_url(links.get('code'))
            rec['urls']['data'] = clean_public_url(links.get('data'))
        self.records.append(rec)
        nt = normalize_title(title)
        y = rec['year']
        if y is not None:
            self.by_title_year[nt, y] = rec
        self.by_title.setdefault(nt, []).append(rec)
        if rec['identifiers']['doi']:
            self.by_doi[rec['identifiers']['doi']] = rec
        for u in rec['urls'].values():
            if isinstance(u, str) and u:
                self.by_url[u] = rec
        return rec

    def merge_bibliography(self, rec, p):
        if not rec:
            return
        if not rec['authors'] and p.get('authors'):
            rec['authors'] = list(p['authors'])
        if rec['year'] is None and p.get('year') is not None:
            rec['year'] = p['year']
        if not rec['venue']:
            rec['venue'] = p.get('venue') or p.get('conference')
        if not rec['publication_status']:
            rec['publication_status'] = p.get('publication_status')
        doi = normalize_doi(p.get('doi') or p.get('paperId'))
        if doi:
            rec['identifiers']['doi'] = rec['identifiers']['doi'] or doi
            self.by_doi[doi] = rec
        if p.get('anthology_id'):
            rec['identifiers']['anthology_id'] = rec['identifiers']['anthology_id'] or p['anthology_id']
        for u in [p.get('url'), p.get('source_url')]:
            if isinstance(u, str):
                m = re.search('arxiv\\.org/(?:abs|html|pdf)/(\\d{4}\\.\\d+)', u)
                if m:
                    rec['identifiers']['arxiv_id'] = rec['identifiers']['arxiv_id'] or m.group(1)
        if isinstance(p.get('venue'), str):
            m = re.search('arXiv:(\\d{4}\\.\\d+)', p['venue'], re.I)
            if m:
                rec['identifiers']['arxiv_id'] = rec['identifiers']['arxiv_id'] or m.group(1)
        if not rec['abstract'] and p.get('abstract'):
            rec['abstract'] = p['abstract']
        if not rec['summary'] and p.get('summary'):
            rec['summary'] = p['summary']
        primary = clean_public_url(p.get('url') or p.get('source_url'))
        if primary:
            if not rec['urls']['primary']:
                rec['urls']['primary'] = primary
            elif primary != rec['urls']['primary'] and primary not in rec['urls']['other']:
                rec['urls']['other'].append(primary)
            self.by_url[primary] = rec
        links = p.get('links') or {}
        if isinstance(links, dict):
            for src_key, dst_key in [('paper', 'primary'), ('pdf', 'pdf'), ('code', 'code'), ('data', 'data')]:
                u = clean_public_url(links.get(src_key))
                if not u:
                    continue
                if not rec['urls'][dst_key]:
                    rec['urls'][dst_key] = u
                elif u != rec['urls'][dst_key] and u not in rec['urls']['other']:
                    rec['urls']['other'].append(u)
                self.by_url[u] = rec
        rec['urls']['other'] = unique(rec['urls']['other'])

    def add_source_context(
        self,
        rec,
        source_file,
        *,
        collection=None,
        section=None,
        original_id=None,
        reason=None,
        extra=None,
        project=None,
    ):
        if not rec:
            return
        ctx = {'source_file': source_file}
        if collection:
            ctx['collection'] = collection
        if section:
            ctx['section'] = section
        if original_id:
            ctx['original_id'] = original_id
        if reason:
            ctx['reason'] = reason
        if extra:
            ctx['context'] = extra
        rec['source_contexts'].append(ctx)
        rec['source_contexts'] = unique(rec['source_contexts'])
        if collection and collection not in rec['collections']:
            rec['collections'].append(collection)
        if project and project not in rec['related_projects']:
            rec['related_projects'].append(project)
        if original_id:
            sid = {'source_file': source_file, 'id': original_id}
            if sid not in rec['identifiers']['source_ids']:
                rec['identifiers']['source_ids'].append(sid)

    def add_tags(self, rec, tags):
        if not rec:
            return
        for t in tags or []:
            if t is None:
                continue
            if not isinstance(t, str):
                t = str(t)
            t = t.strip()
            if t and t not in rec['tags']:
                rec['tags'].append(t)

    def add_annotation(self, rec, bucket, source_file, value, label=None):
        if not rec or value in (None, '', [], {}):
            return
        item = {'source_file': source_file, 'value': value}
        if label:
            item['label'] = label
        if item not in rec['annotations'][bucket]:
            rec['annotations'][bucket].append(item)

def main():
    args = parse_args()
    input_dir = args.input_dir
    canonical_out = args.output
    report_out = args.report
    db = CanonicalDB()
    collections = {}
    ancillary = []
    master = load_json(input_dir, 'papers-2026-10-13.json')
    collections['papers-2026-10-13'] = {'source_file': 'papers-2026-10-13.json', 'type': 'legacy_paper_collection', 'purpose': master.get('curation', {}).get('purpose'), 'paper_count': master.get('paper_count'), 'source_scope': master.get('scope'), 'status': 'merged'}
    topic_by_pid = {}
    for ti in master.get('topic_index', []):
        for pid in ti.get('paper_ids', []):
            topic_by_pid.setdefault(pid, []).append({'id': ti.get('id'), 'label': ti.get('label')})
    for p in master['papers']:
        rec = db.get_or_create(p, p.get('id'))
        db.merge_bibliography(rec, p)
        db.add_source_context(rec, 'papers-2026-10-13.json', collection='papers-2026-10-13', original_id=p.get('id'), reason='Curated reusable source list for grading, representations, interpretability, clinical decision support, and adaptation.')
        db.add_tags(rec, p.get('tags', []) + ([p.get('category')] if p.get('category') else []))
        for ti in topic_by_pid.get(p.get('id'), []):
            db.add_tags(rec, [ti['id'], ti['label']])
        if 'grading_triage' in (p.get('collections') or []):
            db.add_source_context(rec, 'grading-triage-2026-10-13.json', collection='grading-triage-2026-10-13', original_id=p.get('id'), reason='Explicit 21-paper grading-triage subset of the master collection.', project='short-answer-grading-triage')
        db.add_annotation(rec, 'relevance', 'papers-2026-10-13.json', p.get('why_it_matches'), 'why_it_matches')
        db.add_annotation(rec, 'ideas_to_try', 'papers-2026-10-13.json', p.get('idea_to_try'), 'idea_to_try')
        db.add_annotation(rec, 'transfer_limits', 'papers-2026-10-13.json', p.get('transfer_limit'), 'transfer_limit')
        db.add_annotation(rec, 'other', 'papers-2026-10-13.json', p.get('data_access_note'), 'data_access_note')
        db.add_annotation(rec, 'other', 'papers-2026-10-13.json', p.get('reading_priority'), 'reading_priority')
        db.add_annotation(rec, 'other', 'papers-2026-10-13.json', p.get('verification'), 'verification')
    collections['grading-triage-2026-10-13'] = {'source_file': 'grading-triage-2026-10-13.json', 'type': 'legacy_subset', 'paper_count': 21, 'subset_of': 'papers-2026-10-13', 'selection': 'papers whose collections contains grading_triage', 'status': 'merged_as_membership'}
    short = load_json(input_dir, 'short_answer_research_papers.json')
    collections['short-answer-research-papers'] = {'source_file': 'short_answer_research_papers.json', 'type': 'thematic_research_map', 'status': 'merged', 'updated': short.get('updated'), 'scope': short.get('scope')}
    for group in short.get('groups', []):
        topic = group.get('topic')
        for p in group.get('papers', []):
            rec = db.get_or_create(p)
            db.merge_bibliography(rec, p)
            db.add_source_context(rec, 'short_answer_research_papers.json', collection='short-answer-research-papers', section=topic, reason=p.get('project_context') or p.get('relevance') or p.get('novelty'), project='short-answer-research')
            db.add_tags(rec, [topic])
            db.add_annotation(rec, 'novelty', 'short_answer_research_papers.json', p.get('novelty'), 'novelty')
            db.add_annotation(rec, 'relevance', 'short_answer_research_papers.json', p.get('project_context'), 'project_context')
            db.add_annotation(rec, 'relevance', 'short_answer_research_papers.json', p.get('relevance'), 'relevance')
            db.add_annotation(rec, 'representation_notes', 'short_answer_research_papers.json', p.get('representation'), 'representation')
            db.add_annotation(rec, 'limitations', 'short_answer_research_papers.json', p.get('limitations'), 'limitations')
            db.add_annotation(rec, 'other', 'short_answer_research_papers.json', p.get('review_depth'), 'review_depth')
            db.add_annotation(rec, 'other', 'short_answer_research_papers.json', p.get('approximation_analysis'), 'approximation_analysis')
            db.add_annotation(rec, 'other', 'short_answer_research_papers.json', p.get('implementation_source'), 'implementation_source')
    lit = load_json(input_dir, 'lit-search-results.json')
    collections['lit-search-results'] = {'source_file': 'lit-search-results.json', 'type': 'search_results', 'paper_count': len(lit), 'status': 'merged'}
    for p in lit:
        rec = db.get_or_create(p)
        db.merge_bibliography(rec, p)
        db.add_source_context(rec, 'lit-search-results.json', collection='lit-search-results', original_id=p.get('paperId'), reason=p.get('relevance'), extra={'matched_queries': p.get('matchedQueries')}, project='short-answer-research')
        db.add_annotation(rec, 'relevance', 'lit-search-results.json', p.get('relevance'), 'relevance')
        db.add_annotation(rec, 'other', 'lit-search-results.json', {'matched_queries': p.get('matchedQueries'), 'citation_count': p.get('citationCount'), 'citation_count_source': p.get('citationCountSource'), 'citation_count_as_of': p.get('citationCountAsOf')}, 'search_metadata')
    rel = load_json(input_dir, 'related_papers_reading_list.json')
    collections['related-papers-reading-list'] = {'source_file': 'related_papers_reading_list.json', 'type': 'reading_list', 'paper_count': len(rel.get('papers', [])), 'status': 'merged', 'purpose': rel.get('purpose')}
    for p in rel.get('papers', []):
        rec = db.get_or_create(p, p.get('id'))
        db.merge_bibliography(rec, p)
        db.add_source_context(rec, 'related_papers_reading_list.json', collection='related-papers-reading-list', original_id=p.get('id'), reason=p.get('why_related'), project='representation-research')
        db.add_tags(rec, (p.get('themes') or []) + ([p.get('relation_label')] if p.get('relation_label') else []))
        db.add_annotation(rec, 'relevance', 'related_papers_reading_list.json', p.get('why_related'), 'why_related')
        db.add_annotation(rec, 'why_read', 'related_papers_reading_list.json', p.get('why_read'), 'why_read')
        db.add_annotation(rec, 'other', 'related_papers_reading_list.json', p.get('reading_priority'), 'reading_priority')
    ica = load_json(input_dir, 'ica_semantics_nlp_papers_update.json')
    collections['ica-semantics-nlp-papers'] = {'source_file': 'ica_semantics_nlp_papers_update.json', 'type': 'thematic_research_map', 'status': 'merged', 'updated': ica.get('updated'), 'topic': ica.get('topic'), 'scope_note': ica.get('scope_note')}
    for section in ['papers', 'adjacent_papers']:
        for p in ica.get(section, []):
            rec = db.get_or_create(p, p.get('id'))
            db.merge_bibliography(rec, p)
            relation = p.get('relationship_to_topic')
            reason = p.get('relevance') or p.get('why_adjacent')
            db.add_source_context(rec, 'ica_semantics_nlp_papers_update.json', collection='ica-semantics-nlp-papers', section=section, original_id=p.get('id'), reason=reason, project='ica-semantics')
            db.add_tags(rec, (p.get('themes') or []) + ([relation] if relation else []))
            db.add_annotation(rec, 'relevance', 'ica_semantics_nlp_papers_update.json', p.get('relevance'), 'relevance')
            db.add_annotation(rec, 'relevance', 'ica_semantics_nlp_papers_update.json', p.get('why_adjacent'), 'why_adjacent')
            db.add_annotation(rec, 'boundaries', 'ica_semantics_nlp_papers_update.json', p.get('important_boundary'), 'important_boundary')
            db.add_annotation(rec, 'representation_notes', 'ica_semantics_nlp_papers_update.json', p.get('representation_level'), 'representation_level')
            db.add_annotation(rec, 'other', 'ica_semantics_nlp_papers_update.json', {'relationship_to_topic': p.get('relationship_to_topic'), 'evidence_status': p.get('evidence_status'), 'uses_ica': p.get('uses_ica'), 'uses_bert_or_transformer': p.get('uses_bert_or_transformer'), 'uses_contextual_token_representations': p.get('uses_contextual_token_representations'), 'uses_graph_structure': p.get('uses_graph_structure'), 'graph_role': p.get('graph_role')}, 'method_flags')
    auth = load_json(input_dir, 'authorship_stylometry_research_map.json')
    collections['authorship-stylometry-research-map'] = {'source_file': 'authorship_stylometry_research_map.json', 'type': 'thematic_research_map', 'paper_count': len(auth.get('selected_sources', [])), 'status': 'merged', 'scope': auth.get('scope')}
    for p in auth.get('selected_sources', []):
        rec = db.get_or_create(p)
        db.merge_bibliography(rec, p)
        db.add_source_context(rec, 'authorship_stylometry_research_map.json', collection='authorship-stylometry-research-map', reason=p.get('role'), project='authorship-stylometry')
        db.add_tags(rec, ['authorship', 'stylometry'])
        db.add_annotation(rec, 'relevance', 'authorship_stylometry_research_map.json', p.get('role'), 'role')

    def merge_analysis_file(fn, record, project=None, collection=None):
        p = record.get('paper') or {}
        rec = db.get_or_create(p)
        db.merge_bibliography(rec, p)
        coll = collection or fn.rsplit('.', 1)[0]
        db.add_source_context(rec, fn, collection=coll, reason='Detailed evidence/representation analysis record.', project=project)
        analysis = {k: deepcopy(v) for k, v in record.items() if k != 'paper'}
        rec['analysis_records'].append({'source_file': fn, 'schema': 'evidence_record', 'analysis': analysis})
    merge_analysis_file('dygkt_holdout.json', load_json(input_dir, 'dygkt_holdout.json'), project='representation-research', collection='detailed-paper-analyses')
    merge_analysis_file('ica_calibration.json', load_json(input_dir, 'ica_calibration.json'), project='ica-semantics', collection='detailed-paper-analyses')
    for record in load_json(input_dir, 'five_paper_stress_test_bundle.json'):
        merge_analysis_file('five_paper_stress_test_bundle.json', record, collection='five-paper-stress-test')
    collections['detailed-paper-analyses'] = {'source_files': ['dygkt_holdout.json', 'ica_calibration.json'], 'type': 'detailed_evidence_records', 'status': 'merged'}
    collections['five-paper-stress-test'] = {'source_file': 'five_paper_stress_test_bundle.json', 'type': 'detailed_evidence_bundle', 'paper_count': 5, 'status': 'merged'}
    groups = load_json(input_dir, 'research_groups_collaboration_reference_with_links.json')
    collections['research-groups-collaboration'] = {'source_file': 'research_groups_collaboration_reference_with_links.json', 'type': 'group_collaboration_index', 'status': 'merged', 'group_count': len(groups.get('groups', []))}
    for g in groups.get('groups', []):
        for pl in g.get('paper_links', []):
            p = {'title': pl.get('title'), 'url': pl.get('url')}
            rec = db.get_or_create(p)
            db.merge_bibliography(rec, p)
            ctx = {'group': g.get('group'), 'organizations': g.get('organizations'), 'research_overlap': g.get('research_overlap'), 'collaboration_signal': g.get('collaboration_signal'), 'why_watch': g.get('why_watch')}
            db.add_source_context(rec, 'research_groups_collaboration_reference_with_links.json', collection='research-groups-collaboration', section=g.get('group'), reason=g.get('why_watch'), extra=ctx, project='representation-research')
            db.add_tags(rec, g.get('research_overlap') or [])
            db.add_annotation(rec, 'relevance', 'research_groups_collaboration_reference_with_links.json', g.get('why_watch'), 'why_watch')
    work = load_json(input_dir, 'workshop_review_sources.json')
    collections['workshop-review-sources'] = {'source_file': 'workshop_review_sources.json', 'type': 'mixed_resource_collection', 'status': 'merged_as_paper_context_plus_ancillary_resources', 'source_count': len(work.get('sources', []))}
    for s in work.get('sources', []):
        nt = normalize_title(s.get('title', ''))
        rec = None
        if nt in db.by_title and len(db.by_title[nt]) == 1:
            rec = db.by_title[nt][0]
        if not rec:
            matches = [r for r in db.records if nt and (nt in normalize_title(r['title']) or normalize_title(r['title']) in nt)]
            if len(matches) == 1 and len(nt.split()) >= 3:
                rec = matches[0]
        if rec and s.get('id') not in {'bea27', 'bea26', 'proceedings', 'xaied', 'baseline', 'collection'}:
            db.add_source_context(rec, 'workshop_review_sources.json', collection='workshop-review-sources', original_id=s.get('id'), reason=s.get('review_note'), extra={'url': clean_public_url(s.get('url'))}, project='short-answer-research')
            db.add_annotation(rec, 'why_read', 'workshop_review_sources.json', s.get('review_note'), 'review_note')
            u = clean_public_url(s.get('url'))
            if u and u != rec['urls']['primary'] and (u not in rec['urls']['other']):
                rec['urls']['other'].append(u)
        else:
            resource = {'source_file': 'workshop_review_sources.json', **s}
            resource['url'] = clean_public_url(resource.get('url'))
            ancillary.append(resource)
    for rec in db.records:
        rec['tags'] = sorted(unique(rec['tags']), key=str.lower)
        rec['related_projects'] = sorted(unique(rec['related_projects']), key=str.lower)
        rec['collections'] = sorted(unique(rec['collections']), key=str.lower)
        rec['source_contexts'] = unique(rec['source_contexts'])
        rec['identifiers']['source_ids'] = unique(rec['identifiers']['source_ids'])
        rec['analysis_records'] = unique(rec['analysis_records'])
        rec['urls']['other'] = unique(rec['urls']['other'])
    db.records.sort(key=lambda r: (r['year'] is None, -(r['year'] or 0), r['title'].lower()))
    pending = [
        {
            'source_file': 'nvidia_research_adjacent_papers.json',
            'reason': 'Not included in the current migration. Preserve for a later source pass.',
        },
        {
            'source_file': 'workload_representation_landscape_v2.json',
            'reason': 'Not included in the current migration. Preserve for a later source pass.',
        },
    ]
    excluded = [
        {
            'source_file': 'research_groups_collaboration_reference.json',
            'reason': (
                'Superseded by research_groups_collaboration_reference_with_links.json, '
                'which contains the same group structure plus paper links.'
            ),
        },
        {
            'source_file': 'research_state.json',
            'reason': 'Research-state/context artifact, not a paper collection.',
        },
        {
            'source_file': 'research_identity_questions_with_fit_context.json',
            'reason': 'Research identity/fit context, not a paper collection.',
        },
        {
            'source_file': 'ml conferences.json',
            'reason': 'Conference/deadline reference, not a paper collection.',
        },
        {
            'source_file': 'manifest.json',
            'reason': 'Project manifest, not a literature collection.',
        },
        {
            'source_file': 'summary.json',
            'reason': 'Project summary metadata, not directly merged as paper records.',
        },
    ]
    canonical = {
        'schema_version': '0.2.0',
        'database_name': 'research_literature',
        'updated': date.today().isoformat(),
        'description': (
            'Canonical, deduplicated literature store. Each paper appears once; '
            'project relevance, collection membership, annotations, and provenance '
            'remain attached to that paper record.'
        ),
        'collections': collections,
        'papers': db.records,
    }
    migration_report = {
        'schema_version': '0.2.0',
        'canonical_file': canonical_out.name,
        'canonical_paper_count': len(db.records),
        'source_context_count': sum(
            len(record['source_contexts']) for record in db.records
        ),
        'deduplication_note': (
            'Exact identifier/title matches and safe title matching were merged. '
            'Sparse research-group paper links were retained as canonical records '
            'when no richer record existed.'
        ),
        'pending_sources': pending,
        'excluded_nonpaper_or_superseded_sources': excluded,
        'ancillary_resources_not_in_canonical_database': ancillary,
    }
    canonical_out.parent.mkdir(parents=True, exist_ok=True)
    report_out.parent.mkdir(parents=True, exist_ok=True)
    with canonical_out.open('w', encoding='utf-8') as file:
        json.dump(canonical, file, ensure_ascii=False, indent=2)
        file.write('\n')
    with report_out.open('w', encoding='utf-8') as file:
        json.dump(migration_report, file, ensure_ascii=False, indent=2)
        file.write('\n')
    print(f'wrote {canonical_out} ({len(db.records)} papers)')
    print(f'wrote {report_out}')


if __name__ == '__main__':
    main()
