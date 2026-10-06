"""Import immutable public chart tables. Never reads player data."""
import argparse
import csv
import hashlib
import io
import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--ref', default='d3e36b180273cb9bf856d8b72f5d525ae30913db')
args = parser.parse_args()
if not re.fullmatch('[0-9a-f]{40}', args.ref):
    parser.error('--ref must be an immutable commit SHA')
base = f'https://raw.githubusercontent.com/Catrong/phi-plugin/{args.ref}/'
def read(path):
    return urllib.request.urlopen(base + path, timeout=40).read()
metadata = {r['id']: r for r in csv.DictReader(io.StringIO(read('resources/info/info.csv').decode('utf-8-sig')), delimiter='\t')}
# Reviewed upstream directory listing at the pinned revision; holes are intentional.
codes = [92,93,94,95,96,98,99,100,101,102,103,104,105,106,108,109,110,111,112,113,115,116,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,148,149,151,152,153,154,155,157]
def load(code):
    prefix = f'resources/info/oldInfo/{code}/'
    info = json.loads(read(prefix + 'info.json'))
    raw = read(prefix + 'change.csv')
    assert int(info['version_code']) == code
    rows = list(csv.DictReader(io.StringIO(raw.decode('utf-8-sig')), delimiter='\t'))
    assert len(rows) > 100 and len({r['id'] for r in rows}) == len(rows)
    songs = []
    for row in rows:
        m = metadata.get(row['id'], {})
        constants = [float(row.get(level) or 0) for level in ['EZ','HD','IN','AT']]
        assert all(0 <= value <= 20 for value in constants)
        songs.append({'id': row['id'].removesuffix('.0'), 'title': row.get('song') or m.get('song') or row['id'], 'composer': row.get('composer') or m.get('composer') or '', 'constants': constants})
    return {'code': code, 'label': info['version_label'], 'revision': hashlib.sha256(raw).hexdigest(), 'sourceRef': args.ref, 'songs': songs}
snapshots = list(ThreadPoolExecutor(6).map(load, codes))
root = Path(__file__).resolve().parents[1]
bundle = {'formatVersion': 1, 'source': 'Catrong/phi-plugin', 'snapshots': snapshots}
(root/'src/web/catalog-bundle.js').write_text('globalThis.phigrosCatalogBundle = '+json.dumps(bundle, ensure_ascii=False, separators=(',', ':'))+';\n', encoding='utf-8')
(root/'third_party/phi-plugin-resources.LICENSE').write_bytes(read('resources/LICENSE'))
print(f'Imported {len(snapshots)} version snapshots at {args.ref}')
