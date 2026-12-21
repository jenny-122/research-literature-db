import argparse
import json
import shutil
import tempfile
import threading
from collections import Counter
from time import monotonic
from functools import partial
from http.server import ThreadingHTTPServer

from playwright.sync_api import sync_playwright, expect

from benchmark_wasm import QuietHandler, ROOT


def duckdb_request(url):
    return 'duckdb-' in url or '/assets/analytics-' in url


def check_analytics(page, papers):
    expect(page.locator('#analytics [role=status]')).to_have_text('DuckDB ready.', timeout=30000)
    year_counts = Counter(p['year'] for p in papers)
    expected_years = [[str(year), str(count)] for year, count in sorted(year_counts.items(), reverse=True)]
    pair_counts = Counter((tag, area) for p in papers for tag in p['tags'] for area in p['research_areas'])
    expected_pairs = [[tag, area, str(count)] for (tag, area), count in
                      sorted(pair_counts.items(), key=lambda item: (-item[1], *item[0]))[:10]]
    assert page.locator('[data-analytics-years] tbody tr').evaluate_all(
        '(rows) => rows.map(row => [...row.cells].map(cell => cell.textContent))') == expected_years
    assert page.locator('[data-analytics-pairs] tbody tr').evaluate_all(
        '(rows) => rows.map(row => [...row.cells].map(cell => cell.textContent))') == expected_pairs


def check_site(browser, url, papers, width, height):
    context = browser.new_context(viewport={'width': width, 'height': height})
    try:
        page = context.new_page()
        errors, requests = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        context.on('request', lambda request: requests.append(request.url))
        page.route('https://**/*', lambda route: route.abort())
        start = monotonic()
        page.goto(url)
        expect(page.locator('#count')).to_have_text(f'{len(papers)} papers')
        expect(page.locator('.paper')).to_have_count(len(papers))
        assert page.locator('.paper h2').all_text_contents() == [p['title'] for p in papers]
        for index, paper in enumerate(papers):
            if paper['urls']['primary']:
                assert page.locator('.paper').nth(index).locator('h2 a').get_attribute('href') == paper['urls']['primary']

        assert sum(request.endswith('.db') for request in requests) == 1
        expect(page.locator('[data-analytics-loading]')).to_have_value('preload')
        assert not page.locator('#analytics').evaluate('(panel) => panel.open')
        check_analytics(page, papers)
        elapsed = monotonic() - start
        assert any(duckdb_request(request) for request in requests)
        assert sum('duckdb-' in request and request.endswith('.wasm') for request in requests) == 1
        assert sum('sql-wasm-' in request and request.endswith('.wasm') for request in requests) == 1
        assert not any(request.endswith('.json') or 'extensions.duckdb.org' in request for request in requests)
        initial_requests = len(requests)
        search = page.locator('#search')
        expect(search).to_have_attribute('placeholder',
                                         'Search' if width <= 640 else 'Search: title, author, venue, tag, or project')
        for query in ['ICA', 'rubrics', 'triev', 'not-found-123', '']:
            search.fill(query)
            expected = [p for p in papers if any(query.lower() in value.lower() for value in
                        [p['title'], *p['authors'], p['venue'] or '', *p['tags']])]
            expect(page.locator('.paper')).to_have_count(len(expected))
            suffix = 'paper' if len(expected) == 1 else 'papers'
            expect(page.locator('#count')).to_have_text(f'{len(expected)} {suffix}')
            assert page.locator('.paper h2').all_text_contents() == [p['title'] for p in expected]
            if query and expected:
                expect(page.locator('.paper mark').first).to_be_visible()
                expect(page.locator('.search-reason')).to_have_count(len(expected))
        assert len(requests) == initial_requests
        assert not errors, errors
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('#analytics summary').click()
        expect(page.locator('[data-analytics-years]')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        print(f'{width}x{height}: preload, search and analytics passed ({elapsed:.2f}s to ready)', flush=True)
        if width == 1440:
            page.locator('[data-analytics-loading]').select_option('on-demand')
            return context.storage_state()
    finally:
        context.close()


def check_on_demand(browser, url, papers, state):
    context = browser.new_context(storage_state=state)
    try:
        page = context.new_page()
        requests = []
        context.on('request', lambda request: requests.append(request.url))
        page.route('https://**/*', lambda route: route.abort())
        page.goto(url)
        expect(page.locator('#count')).to_have_text(f'{len(papers)} papers')
        expect(page.locator('[data-analytics-loading]')).to_have_value('on-demand')
        page.locator('#search').fill('rubrics')
        expect(page.locator('.paper mark').first).to_be_visible()
        expect(page.locator('#analytics [role=status]')).to_have_text('DuckDB is not loaded.')
        assert not any(duckdb_request(request) for request in requests)
        page.locator('#analytics summary').click()
        check_analytics(page, papers)
        assert any(duckdb_request(request) for request in requests)
        assert sum(request.endswith('.db') for request in requests) == 1
        page.locator('[data-analytics-loading]').select_option('preload')
        page.reload()
        expect(page.locator('[data-analytics-loading]')).to_have_value('preload')
        check_analytics(page, papers)
        print('on-demand: deferred download, persisted preference and return to preload passed', flush=True)
    finally:
        context.close()


def check_analytics_failure(browser, url, papers):
    context = browser.new_context()
    try:
        page = context.new_page()
        page.route('https://**/*', lambda route: route.abort())
        page.route('**/assets/analytics-*.js', lambda route: route.abort())
        page.goto(url)
        expect(page.locator('#count')).to_have_text(f'{len(papers)} papers')
        expect(page.locator('#analytics [role=status]')).to_contain_text('Search is still available')
        page.locator('#search').fill('rubrics')
        expect(page.locator('.paper mark').first).to_be_visible()
        print('analytics failure: search remains operational', flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium')
    args = parser.parse_args()
    papers = json.loads((ROOT / 'data/papers.json').read_text())['papers']
    with tempfile.TemporaryDirectory() as directory:
        # serve under a project subpath, as on GitHub Pages
        shutil.copytree(ROOT / 'dist', f'{directory}/research-literature-db')
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=directory))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.chromium, headless=True,
                                                      args=['--no-sandbox', '--disable-dev-shm-usage'])
                try:
                    url = f'http://127.0.0.1:{server.server_port}/research-literature-db/'
                    state = None
                    for width, height in [(390, 844), (768, 1024), (1440, 900), (2560, 1440)]:
                        saved = check_site(browser, url, papers, width, height)
                        if saved is not None:
                            state = saved
                    assert state is not None
                    check_on_demand(browser, url, papers, state)
                    check_analytics_failure(browser, url, papers)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
