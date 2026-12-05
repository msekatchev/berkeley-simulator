#!/usr/bin/env python3
"""Build the driving graphs for the game from an OpenStreetMap extract.

Usage:
  1. Download the ways of the campus area from Overpass (JSON):
       curl --data-urlencode 'data=[out:json][timeout:90];way["highway"](37.8675,-122.2675,37.8772,-122.2485);(._;>;);out body;' \
            https://overpass-api.de/api/interpreter -o osm.json
  2. python3 tools/gen_roads.py osm.json   ->  game/data/roads.js

Two graphs come out, in the map's local metres (x east, z south, origin as in playground/berkeley/app.js):
  car:  streets and campus service roads (no parking aisles, driveways, tunnels)
  cart: walkways, plazas, paths and service roads a campus accessibility cart can use (no steps, no indoor corridors)
Each graph: nodes [[x, z], ...] and edges [a, b, flags, cls, [x, z, x, z, ...interior points]].
flags bit 1 = one-way (a -> b). cls = road class index into CLASSES.
"""
import json, math, sys, pathlib
from collections import defaultdict

LAT0, LON0 = 37.87206, -122.25782
M_LAT, M_LON = 110574.0, 111320.0 * math.cos(math.radians(LAT0))
# map extent (manifest bbox_xz), a little inside it
XMIN, XMAX, ZMIN, ZMAX = -800, 785, -500, 425

CLASSES = ['secondary', 'tertiary', 'residential', 'unclassified', 'service', 'pedestrian', 'footway', 'path']
CAR = {'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential', 'unclassified', 'service', 'living_street'}
CART = {'service', 'pedestrian', 'footway', 'path', 'cycleway', 'living_street', 'unclassified', 'residential'}
CLS_OF = {'secondary_link': 'secondary', 'tertiary_link': 'tertiary', 'living_street': 'residential', 'cycleway': 'path'}


def ll2xz(lat, lon):
    return ((lon - LON0) * M_LON, -(lat - LAT0) * M_LAT)


def usable(t, kinds):
    hw = t.get('highway')
    if hw not in kinds:
        return False
    if t.get('area') == 'yes' or t.get('indoor') == 'yes' or t.get('tunnel') in ('yes', 'building_passage', 'culvert'):
        return False
    try:
        if float(t.get('layer', '0')) < 0:
            return False
    except ValueError:
        pass
    if t.get('level') not in (None, '0'):
        return False
    if kinds is CAR and hw == 'service' and t.get('service') in ('parking_aisle', 'driveway', 'drive-through', 'emergency_access'):
        return False
    if kinds is CAR and t.get('access') == 'no' and t.get('motor_vehicle') not in ('yes', 'destination', 'permissive'):
        return False
    return True


def build(ways, nodes, kinds):
    use = [w for w in ways if usable(w['tags'], kinds)]
    count = defaultdict(int)
    for w in use:
        for i, n in enumerate(w['nodes']):
            count[n] += 2 if i in (0, len(w['nodes']) - 1) else 1
    inside = {n: XMIN <= nodes[n][0] <= XMAX and ZMIN <= nodes[n][1] <= ZMAX for n in count}

    edges = []
    for w in use:
        t = w['tags']
        ow = t.get('oneway') in ('yes', '1', 'true') or t.get('junction') == 'roundabout'
        rev = t.get('oneway') == '-1'
        hw = t['highway']
        cls = CLASSES.index(CLS_OF.get(hw, hw))
        seq = []
        for n in w['nodes']:
            if not inside[n]:          # clip at the map edge: break the way there
                if len(seq) >= 2:
                    edges.append((seq, ow, rev, cls))
                seq = []
                continue
            seq.append(n)
            if len(seq) >= 2 and count[n] >= 2:   # junction (or way end): close an edge
                edges.append((seq, ow, rev, cls))
                seq = [n]
        if len(seq) >= 2:
            edges.append((seq, ow, rev, cls))

    # keep the largest connected component
    adj = defaultdict(set)
    for seq, *_ in edges:
        adj[seq[0]].add(seq[-1]); adj[seq[-1]].add(seq[0])
    best, seen = set(), set()
    for s in adj:
        if s in seen:
            continue
        comp, stack = set(), [s]
        while stack:
            u = stack.pop()
            if u in comp:
                continue
            comp.add(u); stack.extend(adj[u] - comp)
        seen |= comp
        if len(comp) > len(best):
            best = comp

    ids, out_nodes, out_edges = {}, [], []
    def nid(n):
        if n not in ids:
            ids[n] = len(out_nodes)
            out_nodes.append([round(nodes[n][0], 1), round(nodes[n][1], 1)])
        return ids[n]
    total = 0.0
    for seq, ow, rev, cls in edges:
        if seq[0] not in best or seq[0] == seq[-1] and len(seq) < 3:
            continue
        if rev:
            seq = seq[::-1]
        pts = [nodes[n] for n in seq]
        length = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
        if length < 0.5:
            continue
        total += length
        interior = [round(c, 1) for n in seq[1:-1] for c in nodes[n]]
        out_edges.append([nid(seq[0]), nid(seq[-1]), 1 if ow else 0, cls, interior])
    return {'nodes': out_nodes, 'edges': out_edges}, total


def main():
    src = json.load(open(sys.argv[1], encoding='utf-8'))
    nodes = {e['id']: ll2xz(e['lat'], e['lon']) for e in src['elements'] if e['type'] == 'node'}
    ways = [e for e in src['elements'] if e['type'] == 'way' and 'tags' in e]
    car, lc = build(ways, nodes, CAR)
    cart, lk = build(ways, nodes, CART)
    print(f"car:  {len(car['nodes'])} nodes, {len(car['edges'])} edges, {lc / 1000:.1f} km")
    print(f"cart: {len(cart['nodes'])} nodes, {len(cart['edges'])} edges, {lk / 1000:.1f} km")
    out = pathlib.Path(__file__).resolve().parent.parent / 'game/data/roads.js'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        '// GENERATED by tools/gen_roads.py from OpenStreetMap (c) OpenStreetMap contributors, ODbL. Do not edit by hand.\n'
        f'export const CLASSES = {json.dumps(CLASSES)};\n'
        f'export const ROADS = {json.dumps({"car": car, "cart": cart}, separators=(",", ":"))};\n',
        encoding='utf-8')
    print('wrote', out)


if __name__ == '__main__':
    main()
