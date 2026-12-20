import re
from pathlib import Path

CANONICAL_PATH = Path('data/research_literature.json')
REPORT_PATH = Path('reports/migration_report.json')
SCHEMA_VERSION = '0.2.0'
BLOCKED_HOSTS = {'chatgpt.com', 'www.chatgpt.com', 'localhost'}


def normalize_title(title):
    return re.sub(r'[^a-z0-9]+', ' ', (title or '').lower()).strip()


def is_blocked_host(host):
    return host in BLOCKED_HOSTS or host.endswith('.chatgpt.com')
