// Berkeley Simulator: the game layer on top of Alain's 3D campus map.
// Loaded by playground/game.html after his app.js. Never edit his files; reach his
// map through window.__BERKELEY__ = { scene, camera, renderer, walkState, keys,
// landmarks, layers, stepWalk, setCinema, ... } (see playground/berkeley/app.js).
import * as THREE from 'three';
import { makeGround } from './ground.js';
import { createTraffic } from './traffic.js';

const waitFor = (test, every = 100) => new Promise((resolve) => {
  const tick = () => (test() ? resolve() : setTimeout(tick, every));
  tick();
});

// ---------------------------------------------------------------- HUD
const css = document.createElement('style');
css.textContent = `
  #gameHud { position: fixed; top: max(12px, env(safe-area-inset-top)); right: 12px; z-index: 12; display: flex; gap: 8px; align-items: center;
    padding: 8px 14px; border-radius: 999px; font: 500 12px var(--sans, system-ui); color: var(--ink, #eee);
    background: var(--panel, rgba(20,20,22,.7)); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
  #gameHud b { font-family: var(--code, monospace); font-size: 13px; }
  #gameHud .sep { opacity: .35; }
  #gameFlash { position: fixed; inset: 0; z-index: 11; pointer-events: none; opacity: 0; transition: opacity .5s;
    background: radial-gradient(ellipse at center, rgba(200,0,0,0) 40%, rgba(200,0,0,.55) 100%); }
  #gameMsg { position: fixed; left: 50%; top: 22%; transform: translateX(-50%); z-index: 12; pointer-events: none;
    font: 600 22px var(--sans, system-ui); color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,.6); opacity: 0; transition: opacity .4s; text-align: center; }
  #gameMsg small { display: block; font-size: 13px; font-weight: 500; opacity: .85; margin-top: 4px; }
`;
document.head.appendChild(css);
const hud = document.createElement('div'); hud.id = 'gameHud';
hud.innerHTML = '<span id="gStatus">Berkeley Simulator · loading map…</span>';
const flash = document.createElement('div'); flash.id = 'gameFlash';
const msg = document.createElement('div'); msg.id = 'gameMsg';
document.body.append(hud, flash, msg);

let msgTimer = 0;
function say(text, sub = '', ms = 1800) {
  msg.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  msg.style.opacity = 1;
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { msg.style.opacity = 0; }, ms);
}

// ---------------------------------------------------------------- start
await waitFor(() => window.__ALL_LOADED__?.() && window.__BERKELEY__);
const B = window.__BERKELEY__;
const ground = await makeGround(B);

const score = { hits: 0, close: 0 };
function drawHud() {
  hud.innerHTML = `<span>Hits <b>${score.hits}</b></span><span class="sep">|</span><span>Close calls <b>${score.close}</b></span>`;
}
const traffic = createTraffic(B, ground, {
  onHit: (e) => {
    score.hits++; drawHud();
    flash.style.transition = 'none'; flash.style.opacity = 1;
    requestAnimationFrame(() => { flash.style.transition = 'opacity .9s'; flash.style.opacity = 0; });
    say(e.kind === 'cart' ? 'Bumped by a campus cart' : `Hit by a ${e.label}!`, `${Math.round(e.speed * 2.237)} mph`);
  },
  onCloseCall: (e) => {
    score.close++; drawHud();
    say('Close call!', `${e.label} · ${Math.round(e.speed * 2.237)} mph`, 1200);
  },
});
drawHud();
say('Watch out for the drivers', 'Press F to walk on campus · cars and campus carts are on the move', 3500);

// Game systems register here and get update(dt, B) each frame.
const systems = [traffic];
export const addSystem = (s) => systems.push(s);

const clock = new THREE.Clock();
(function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  for (const s of systems) s.update(dt, B);
  requestAnimationFrame(loop);
})();

window.__GAME__ = { B, addSystem, systems, hud, traffic, score, ground };
