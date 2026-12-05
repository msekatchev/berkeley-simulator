# Berkeley Simulator

A game built on top of [Alain Fauquex's 3D UC Berkeley campus](https://fauquexa.github.io/playground/berkeley.html):
get around campus while dodging unsafe drivers.

Live: https://msekatchev.github.io/berkeley-simulator/

## Layout

```
index.html                    redirects to playground/game.html
playground/game.html          GENERATED from berkeley.html by tools/make_game_page.py (do not edit)
game/                         the game (ours)
  game.js                     entry point: HUD, score, the per-frame loop
  traffic.js                  cars and accessibility carts driving the road graph, driver personalities
  vehicles.js                 car and cart models
  ground.js                   ground height under vehicles (terrain, roads, bridges)
  audio.js                    synthesized horns, chirps, screeches
  data/roads.js               GENERATED road + walkway graph (tools/gen_roads.py, from OSM)
tools/make_game_page.py       builds game.html: Alain's page + our game script
tools/gen_roads.py            builds game/data/roads.js from an OpenStreetMap extract
sync-map.sh                   pulls the latest map from Alain's repo
playground/berkeley.html      ┐
playground/berkeley/          ├ Alain's map, unmodified (upstream)
assets/toy.css                ┘
```

The game never edits Alain's files. It reaches his map through `window.__BERKELEY__`
(scene, camera, renderer, walkState, keys, landmarks, layers, …), exposed at the end of
`playground/berkeley/app.js`. That keeps map updates conflict-free.

## Running locally

```
python3 -m http.server 8765
```

Open http://localhost:8765/ (hard-reload after edits; browsers cache modules hard).

## Playing

Press **F** (or "walk on campus") to walk, then dodge the traffic. Most drivers are careful and stop for
you; many are not: speeders, drivers who take corners too fast and swing wide, swervers who steer at you,
road ragers who floor it when they see you, drunk drivers who weave and brake for no reason, and drivers
texting and drifting out of their lane. Accessibility carts drive the campus walkways slowly and stop for
pedestrians. Getting hit and close calls are counted top right.

## Pulling map updates

Alain's repo is the `upstream` remote (fetch only). To pull his latest map:

```
./sync-map.sh
git push
```

It merges `upstream/main`, drops the parts of his site we don't use, regenerates
`playground/game.html` and commits.

## Credits

3D campus map, landmark models and code in `playground/berkeley*` by Alain Fauquex, used with
permission. Map data: OpenStreetMap (ODbL), USGS 3DEP.
