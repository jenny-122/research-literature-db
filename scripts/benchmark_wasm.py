import argparse
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
import threading
from contextlib import closing
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def prepare_datasets(directory, copies):
    directory.mkdir()
    source = ROOT / 'data/papers.db'
    data = json.loads((ROOT / 'data/papers.json').read_text())
    original = data['papers']
    for factor in copies:
        size = len(original) * factor
        path = directory / f'papers-{size}.db'
        with closing(sqlite3.connect(f'{source.as_uri()}?mode=ro', uri=True)) as src:
            with closing(sqlite3.connect(path, uri=True)) as db:
                src.backup(db)
                if factor > 1:
                    db.execute('PRAGMA foreign_keys = ON')
                    db.execute('ATTACH ? AS original', (f'{source.as_uri()}?mode=ro',))
                    db.execute('CREATE TEMP TABLE copies (n INTEGER)')
                    db.executemany('INSERT INTO copies VALUES (?)', ((i,) for i in range(1, factor)))
                    tables = [row[0] for row in db.execute(
                        "SELECT name FROM main.sqlite_master WHERE type='table'")]
                    for table in ['papers', *[t for t in tables if t != 'papers']]:
                        columns = [row[1] for row in db.execute(f'PRAGMA main.table_info({table})')]
                        if table != 'papers' and 'paper_id' not in columns:
                            continue
                        expressions = []
                        for col in columns:
                            if (table == 'papers' and col == 'id') or col == 'paper_id':
                                expressions.append(f"o.{col} || ':copy:' || n")
                            elif table == 'papers' and col == 'position':
                                expressions.append(f'o.position + n * {len(original)}')
                            elif table == 'papers' and col == 'doi':
                                expressions.append('NULL')
                            else:
                                expressions.append(f'o.{col}')
                        db.execute(f'INSERT INTO main.{table} SELECT {", ".join(expressions)} '
                                   f'FROM original.{table} o CROSS JOIN copies')
                    db.commit()
                assert db.execute('SELECT count(*) FROM papers').fetchone()[0] == size
                assert not db.execute('PRAGMA foreign_key_check').fetchall()
        papers = [paper if i == 0 else {**paper, 'id': f"{paper['id']}:copy:{i}"}
                  for i in range(factor) for paper in original]
        (directory / f'papers-{size}.json').write_text(json.dumps(
            {'papers': papers}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return [len(original) * factor for factor in copies]


def prepare_site(directory, modules):
    (directory / 'node_modules').symlink_to(modules, target_is_directory=True)
    shutil.copyfile(ROOT / 'scripts/benchmark_wasm.mjs', directory / 'benchmark.mjs')
    (directory / 'index.html').write_text('<!doctype html><script type="module" src="/benchmark.mjs"></script>')
    entry = directory / 'duck-entry.mjs'
    entry.write_text('export * from "@duckdb/duckdb-wasm";\n')
    code = '''
import { rolldown } from "rolldown";
const dir = process.argv[1];
const search = await rolldown({input: "site/src/search.ts", platform: "browser"});
await search.write({file: dir + "/search.js", format: "esm"});
await search.close();
const database = await rolldown({input: "site/src/database.ts", platform: "browser"});
await database.write({file: dir + "/database.js", format: "esm"});
await database.close();
const bundle = await rolldown({input: dir + "/duck-entry.mjs", platform: "browser"});
await bundle.write({file: dir + "/duck-bundle.mjs", format: "esm"});
await bundle.close();
'''
    subprocess.run(['node', '--input-type=module', '-e', code, str(directory)], cwd=ROOT, check=True)


def run(args):
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        prepare_site(directory, args.modules)
        sizes = prepare_datasets(directory / 'datasets', args.copies)
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=directory))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.chromium, headless=True,
                                                      args=['--no-sandbox', '--disable-dev-shm-usage'])
                try:
                    print(json.dumps({'browser': browser.version}), flush=True)
                    for size in sizes:
                        files = {suffix: (directory / 'datasets' / f'papers-{size}.{suffix}').stat().st_size
                                 for suffix in ('db', 'json')}
                        print(json.dumps({'size': size, 'data_bytes': files}), flush=True)
                        for engine in args.engines:
                            context = browser.new_context()
                            try:
                                page = context.new_page()
                                page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
                                page.wait_for_function('typeof window.runBenchmark === "function"')
                                result = page.evaluate(
                                    '([engine,size,rounds]) => window.runBenchmark(engine,size,rounds)',
                                    [engine, size, args.rounds])
                                print(json.dumps(result), flush=True)
                            except Exception as error:
                                print(json.dumps({'size': size, 'engine': engine, 'error': str(error)}), flush=True)
                            finally:
                                context.close()
                finally:
                    browser.close()
        finally:
            server.shutdown()
            server.server_close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--modules', type=lambda path: Path(path).resolve(), required=True)
    parser.add_argument('--chromium', default=os.environ.get('CHROMIUM_EXECUTABLE'))
    parser.add_argument('--copies', nargs='+', type=int, default=[1, 10, 100])
    parser.add_argument('--engines', nargs='+', choices=['javascript', 'sqljs', 'sqljs-projection', 'sqlite', 'duckdb'],
                        default=['javascript', 'sqljs', 'sqlite', 'duckdb'])
    parser.add_argument('--rounds', type=int, default=5)
    args = parser.parse_args()
    if any(factor < 1 for factor in args.copies) or args.rounds < 1:
        parser.error('copies and rounds must be positive')
    run(args)


if __name__ == '__main__':
    main()
