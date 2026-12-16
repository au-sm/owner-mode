#!/usr/bin/env python3
"""Add/refresh a flat "files" list in assets/manifest.json (paths relative to assets/), preserving
every other key the asset pipeline wrote. The engine loader (src/assets.js) only requests files the
manifest lists, so missing assets fall back silently with no 404s. Run after adding or deleting assets:
    python3 tools/make_manifest.py"""
import json, os, sys
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
mf = os.path.join(root, 'manifest.json')
data = {}
if os.path.exists(mf):
    try: data = json.load(open(mf))
    except Exception: data = {}
files = []
for d, _, fs in os.walk(root):
    for f in fs:
        if f.startswith('.') or f.endswith(('.zip', '.md', '.json', '.txt')): continue
        files.append(os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/'))
data['files'] = sorted(files)
json.dump(data, open(mf, 'w'), indent=1)
print(f'{len(files)} files listed in assets/manifest.json', file=sys.stderr)
