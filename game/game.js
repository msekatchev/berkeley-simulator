// Berkeley Simulator: the game layer on top of Alain's 3D campus map.
// Loaded by playground/game.html after his app.js. Never edit his files; reach his
// map through window.__BERKELEY__ = { scene, camera, renderer, walkState, keys,
// landmarks, layers, stepWalk, setCinema, ... } (see playground/berkeley/app.js).
import * as THREE from 'three';

const waitFor = (test, every = 100) => new Promise((resolve) => {
  const tick = () => (test() ? resolve() : setTimeout(tick, every));
  tick();
});

function makeHud() {
  const hud = document.createElement('div');
  hud.id = 'gameHud';
  hud.style.cssText = 'position:fixed;top:max(12px,env(safe-area-inset-top));right:12px;z-index:12;' +
    'padding:8px 12px;border-radius:999px;font:500 12px var(--sans,system-ui);color:var(--ink,#eee);' +
    'background:var(--panel,rgba(20,20,22,.7));-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)';
  hud.textContent = 'Berkeley Simulator · loading map…';
  document.body.appendChild(hud);
  return hud;
}

const hud = makeHud();
await waitFor(() => window.__BERKELEY_READY__?.() && window.__BERKELEY__);
const B = window.__BERKELEY__;
hud.textContent = 'Berkeley Simulator · map ready';

// Game systems register here and get update(dt, B) each frame.
const systems = [];
export const addSystem = (s) => systems.push(s);

const clock = new THREE.Clock();
(function loop() {
  const dt = Math.min(clock.getDelta(), 0.1);
  for (const s of systems) s.update(dt, B);
  requestAnimationFrame(loop);
})();

window.__GAME__ = { B, addSystem, systems, hud };
