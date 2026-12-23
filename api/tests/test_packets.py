"""REQ-API-08 — packets manifest + ZIP download."""
import io
import zipfile

from api.routers import packets


def test_list_packets(client):
    r = client.get('/api/packets')
    assert r.status_code == 200, r.text
    body = r.json()
    assert 'data' in body
    # api/packets.json ships with 4 packets
    assert len(body['data']) >= 4
    slugs = {p['slug'] for p in body['data']}
    assert 'dispensary-startup-kit' in slugs
    for item in body['data']:
        assert item['file_count'] > 0


def test_download_packet_is_zip(client, tmp_path, monkeypatch):
    section = tmp_path / 'example-section'
    section.mkdir()
    for name in ('legality.md', 'licensing.md', 'banking.md'):
        (section / name).write_text('# Example\n\nPlaceholder text.\n')
    monkeypatch.setattr(packets, '_REFS_DIR', tmp_path)
    r = client.get('/api/packets/dispensary-startup-kit/download')
    assert r.status_code == 200
    ctype = r.headers.get('content-type', '')
    assert ctype.startswith('application/zip'), f'Content-Type: {ctype!r}'
    # Unpack and confirm at least 3 .md files inside
    buf = io.BytesIO(r.content)
    with zipfile.ZipFile(buf) as z:
        names = z.namelist()
    md_files = [n for n in names if n.endswith('.md')]
    assert len(md_files) >= 3


def test_download_without_reference_content_404(client, tmp_path, monkeypatch):
    monkeypatch.setattr(packets, '_REFS_DIR', tmp_path)
    r = client.get('/api/packets/dispensary-startup-kit/download')
    assert r.status_code == 404
    assert r.json()['detail'] == 'reference content is not included'


def test_download_invalid_slug_404(client):
    r = client.get('/api/packets/nonexistent-packet/download')
    assert r.status_code == 404


def test_download_traversal_rejected(client):
    # Slug pattern regex must reject anything with slash or dot
    r = client.get('/api/packets/..%2Fetc%2Fpasswd/download')
    assert r.status_code in (400, 404)
