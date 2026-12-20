import re
from pathlib import Path

PAPERS_PATH = Path('data/papers.json')
BLOCKED_HOSTS = {'chatgpt.com', 'www.chatgpt.com', 'localhost'}


def normalize_title(title):
    return re.sub(r'[^a-z0-9]+', ' ', (title or '').lower()).strip()


def is_blocked_host(host):
    return host in BLOCKED_HOSTS or host.endswith('.chatgpt.com')
