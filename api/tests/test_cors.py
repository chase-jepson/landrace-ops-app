"""CORS tests per D-36 and W12 (scoped pages.dev regex).

- landraceops.com + www variant: literal allowlist match.
- landraceops-web-<slug>.pages.dev: regex match (project-scoped preview).
- evil-xyz.pages.dev: MUST NOT match — W12 risk if regex is too loose.
"""


def test_cors_allows_landraceops(client):
    r = client.options(
        '/api/products',
        headers={
            'Origin': 'https://landraceops.com',
            'Access-Control-Request-Method': 'GET',
        },
    )
    assert r.headers.get('access-control-allow-origin') == 'https://landraceops.com'


def test_cors_allows_www_landraceops(client):
    r = client.options(
        '/api/products',
        headers={
            'Origin': 'https://www.landraceops.com',
            'Access-Control-Request-Method': 'GET',
        },
    )
    assert r.headers.get('access-control-allow-origin') == 'https://www.landraceops.com'


def test_cors_allows_project_preview_pages_dev(client):
    r = client.options(
        '/api/products',
        headers={
            'Origin': 'https://landraceops-web-preview123.pages.dev',
            'Access-Control-Request-Method': 'GET',
        },
    )
    assert 'access-control-allow-origin' in r.headers


def test_cors_rejects_arbitrary_pages_dev(client):
    # W12: pages.dev regex must be scoped to landraceops-web-*, not *.pages.dev
    r = client.options(
        '/api/products',
        headers={
            'Origin': 'https://evil-xyz.pages.dev',
            'Access-Control-Request-Method': 'GET',
        },
    )
    assert r.headers.get('access-control-allow-origin') != 'https://evil-xyz.pages.dev'
