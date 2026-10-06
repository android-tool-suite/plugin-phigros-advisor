"""Convert one user's legacy history, without reading credentials or modifying inputs.

Requires an explicit version-boundary JSON file. Output contains only Phigros
profiles + analysis-data and is intended for restore after installing the new plugin.
"""
import argparse
import base64
import datetime
import hashlib
import io
import json
from pathlib import Path
import struct
import subprocess
import zipfile

def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

def read_backup(path):
    with zipfile.ZipFile(path) as outer:
        manifest = json.loads(outer.read('manifest.json'))
        if manifest['formatVersion'] != 3:
            raise ValueError('Only format-v3 backups are supported')
        items = json.loads(outer.read('items.json'))['items']
        with zipfile.ZipFile(io.BytesIO(outer.read('sections/plain.zip'))) as payload:
            integrity = json.loads(payload.read('integrity.json'))
            values = {}
            for name in ['profiles', 'analysis-data']:
                key = 'phigros_advisor/' + name
                if payload.getinfo('payload/'+key).file_size > 64*1024*1024:
                    raise ValueError('Dataset exceeds supported size')
                data = payload.read('payload/' + key)
                if hashlib.sha256(data).hexdigest() != integrity[key]['sha256'] or len(data) != integrity[key]['size']:
                    raise ValueError('Source integrity mismatch')
                values[name] = data
    data = bytearray(values['analysis-data'])
    end = data.rfind(b'PK\x05\x06')
    if end < 0:
        raise ValueError('Missing ZIP directory')
    size, offset = struct.unpack_from('<II', data, end+12)
    repaired = size != end-offset
    if repaired:
        if size-(end-offset) != 12 or data[offset:offset+4] != b'PK\x01\x02':
            raise ValueError('Unsupported ZIP damage; refusing to guess')
        struct.pack_into('<I', data, end+12, end-offset)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if archive.testzip() is not None:
            raise ValueError('Source record CRC mismatch')
        files = {n: json.loads(archive.read(n)) for n in archive.namelist()}
    profiles = json.loads(values['profiles'])
    if len(profiles.get('profiles', [])) != 1:
        raise ValueError('This reviewed converter requires exactly one profile')
    names = list(files)
    save_path = next(n for n in names if n.startswith('saves/'))
    timeline_path = next(n for n in names if n.startswith('timeline-'))
    records_path = next(n for n in names if n.startswith('last-records-'))
    return dict(manifest=manifest, items=items, profiles=profiles, save=files[save_path], events=files[timeline_path], savePath=save_path, timelinePath=timeline_path, recordsPath=records_path, repairedDirectory=repaired)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backup', type=Path)
    parser.add_argument('--boundaries', type=Path, required=True)
    parser.add_argument('--anchor', type=Path, action='append', default=[])
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists() or args.output.with_suffix('.report.json').exists():
        parser.error('Output already exists; use a new path')
    original_hash = hashlib.sha256(args.backup.read_bytes()).hexdigest()
    source = read_backup(args.backup)
    data = {k: source[k] for k in ['profiles','save','events','savePath','timelinePath','recordsPath']}
    data.update(profileId=source['profiles']['selectedProfile'], boundaries=json.loads(args.boundaries.read_text(encoding='utf-8-sig')), anchors=[read_backup(p)['save'] for p in args.anchor], sourceSha256=original_hash)
    result = subprocess.run(['node', str(Path(__file__).with_name('convert-history.mjs'))], input=json_bytes(data), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    converted = json.loads(result.stdout)
    datasets = {'profiles': json_bytes(converted['profiles']), 'analysis-data': base64.b64decode(converted['analysis'], validate=True)}
    with zipfile.ZipFile(io.BytesIO(datasets['analysis-data'])) as check:
        if check.testzip() is not None:
            raise ValueError('Converted ZIP is invalid')
    items = [dict(i, estimatedSize=len(datasets[i['id']])) for i in source['items'] if i['ownerId']=='phigros_advisor' and i['id'] in datasets]
    if len(items) != 2:
        raise ValueError('Source Dataset descriptors are incomplete')
    manifest = dict(source['manifest'], itemCount=2, exportedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
    plain = io.BytesIO()
    with zipfile.ZipFile(plain, 'w', zipfile.ZIP_DEFLATED) as z:
        integrity = {}
        for name, raw in datasets.items():
            key = 'phigros_advisor/' + name
            z.writestr('payload/'+key, raw)
            integrity[key] = {'size': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}
        z.writestr('integrity.json', json_bytes(integrity))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.output, 'x', zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json', json_bytes(manifest))
        z.writestr('items.json', json_bytes({'items': items}))
        z.writestr('sections.json', json_bytes({'sections':[{'id':'plain','protection':'NONE','path':'sections/plain.zip'}]}))
        z.writestr('sections/plain.zip', plain.getvalue())
    # Re-open using an independent ZIP reader and revalidate the actual output.
    check = read_backup(args.output)
    if len(check['events']) != len(source['events']) or len(check['save']['records']) != len(source['save']['records']):
        raise ValueError('Converted counts differ')
    original_records = {(r['id'], r['level']): r for r in source['save']['records']}
    for record in check['save']['records']:
        original = original_records[(record['id'], record['level'])]
        if any(original.get(key) != record.get(key) for key in ['score','accuracy','fc']):
            raise ValueError('Converted source scores changed')
    if hashlib.sha256(args.backup.read_bytes()).hexdigest() != original_hash:
        raise ValueError('Source changed during conversion')
    report = converted['report']
    report['repairedZipDirectory'] = source['repairedDirectory']
    report['outputSha256'] = hashlib.sha256(args.output.read_bytes()).hexdigest()
    args.output.with_suffix('.report.json').write_bytes(json_bytes(report))
    print(json.dumps({k:report[k] for k in ['nodes','records','corrections','anchorChecks','repairedZipDirectory','outputSha256']},ensure_ascii=False,indent=2))

if __name__ == '__main__':
    main()
