from pathlib import Path
from tempfile import TemporaryDirectory

from migrate import migrate
from literature_common import PAPERS_PATH


SITE_DATABASE = PAPERS_PATH.with_name('site-papers.db')


def build_site_database():
    # publish only a disposable snapshot; never overwrite an editable database
    with TemporaryDirectory(dir=SITE_DATABASE.parent) as directory:
        snapshot = Path(directory) / SITE_DATABASE.name
        count = migrate(PAPERS_PATH, snapshot)
        snapshot.replace(SITE_DATABASE)
    print(f'{SITE_DATABASE}: built ({count} papers)')


if __name__ == '__main__':
    build_site_database()
