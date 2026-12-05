# Berkeley Simulator

A game built on top of [Alain Fauquex's 3D UC Berkeley campus](https://fauquexa.github.io/playground/berkeley.html):
get around campus while dodging unsafe drivers.

Live: https://msekatchev.github.io/berkeley-simulator/

## Layout

```
index.html                    redirects to playground/game.html
playground/game.html          GENERATED from berkeley.html by tools/make_game_page.py (do not edit)
game/                         the game (ours): game.js is the entry point
tools/make_game_page.py       builds game.html: Alain's page + our game script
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
