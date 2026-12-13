#!/usr/bin/env python3
"""Zet achter elk eigen js/css-bestand in de html-pagina's een versie (?v=...) op basis van de inhoud.

Zo haalt elke browser na een update meteen de nieuwe bestanden op, en blijft wat niet
veranderde gewoon uit het geheugen komen. Uitvoeren vóór je iets live zet:

    python3 tools/versie.py
"""
import hashlib, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = ['index.html']
PAT = re.compile(r'((?:src|href)=")((?:js|css|lib)/[^"?#]+\.(?:js|css))(?:\?v=[0-9a-f]+)?(")')

changed = 0
for name in PAGES:
    page = ROOT / name
    html = page.read_text(encoding='utf-8')
    def stamp(m):
        f = ROOT / m.group(2)
        if not f.is_file():
            sys.exit(f'{name}: bestand niet gevonden: {m.group(2)}')
        v = hashlib.sha1(f.read_bytes()).hexdigest()[:8]
        return f'{m.group(1)}{m.group(2)}?v={v}{m.group(3)}'
    new = PAT.sub(stamp, html)
    if new != html:
        page.write_text(new, encoding='utf-8'); changed += 1
    print(f'{name}: {len(PAT.findall(new))} bestanden van een versie voorzien' + (' (bijgewerkt)' if new != html else ' (al juist)'))
