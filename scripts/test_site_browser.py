import argparse
import json
import shutil
import tempfile
import threading
from functools import partial
from http.server import ThreadingHTTPServer

from playwright.sync_api import sync_playwright, expect

from benchmark_wasm import QuietHandler, ROOT


def check_site(browser, url, papers, width, height):
    context = browser.new_context(viewport={'width': width, 'height': height})
    try:
        page = context.new_page()
        errors, requests = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: requests.append(request.url))
        page.route('https://**/*', lambda route: route.abort())
        page.goto(url)
        expect(page.locator('#count')).to_have_text(f'{len(papers)} papers')
        expect(page.locator('.paper')).to_have_count(len(papers))
        assert page.locator('.paper h2').all_text_contents() == [p['title'] for p in papers]
        for index, paper in enumerate(papers):
            if paper['urls']['primary']:
                assert page.locator('.paper').nth(index).locator('h2 a').get_attribute('href') == paper['urls']['primary']

        assert sum(request.endswith('.db') for request in requests) == 1
        assert sum(request.endswith('.wasm') for request in requests) == 1
        assert not any(request.endswith('.json') or 'duckdb' in request for request in requests)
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
        print(f'{width}x{height}: passed', flush=True)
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
                    for width, height in [(390, 844), (768, 1024), (1440, 900), (2560, 1440)]:
                        check_site(browser, f'http://127.0.0.1:{server.server_port}/research-literature-db/',
                                   papers, width, height)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
