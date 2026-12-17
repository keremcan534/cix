#!/usr/bin/env python3
"""Specs for every live shop frame, from a read-only export of the live catalog (panel overrides included).

    psql ... -A -F'|' -c "SELECT id, builtin, name, price, days, min_vip, enabled, soon, sort, art_px, hole, hole_x,
        hole_y, motion_px, motion_bytes, art_url, motion_url FROM shop_items WHERE kind = 'frame' AND deleted_at IS NULL"
        > export.psv
    (pictures fetched into old/<id>.png and old/<id>-m.webp)
    python specs_from_export.py export.psv old/ > specs.json

The app's own frames (builtin rows) have no picture here: they are in app/assets/frames and get specs of their own.
"""
import json
import os
import sys

RANK = {'sf210', 'sf211', 'sf212', 'sf213', 'sf214'}


def main(export, pics):
    specs = []
    lines = open(export, encoding='utf8').read().splitlines()
    for line in lines[1:]:
        p = line.split('|')
        if len(p) < 17 or not p[15]:
            continue
        id_ = p[0]
        sp = {'id': id_, 'name': p[2], 'still': os.path.join(pics, f'{id_}.png'), 'price': int(p[3] or 0),
              'minVip': int(p[5] or 0), 'motif': 'auto', 'tier': 'auto', 'palette': 'auto', 'speed': 1}
        m = os.path.join(pics, f'{id_}-m.webp')
        if os.path.exists(m):
            sp['motion'] = m
        if p[11]:
            sp['hint'] = [float(p[11]), float(p[12])]
        if p[10]:
            sp['guess'] = float(p[10])
        if id_ in RANK or id_.startswith('sf9000'):  # the Rütbe and VIP set frames: the most light
            sp['rank'] = True
        specs.append(sp)
    json.dump(specs, sys.stdout, ensure_ascii=False, indent=0)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
