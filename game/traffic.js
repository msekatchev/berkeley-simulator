// Traffic: cars on the streets and campus service roads, accessibility carts on the walkways.
// Vehicles follow the OSM road graph (game/data/roads.js) keeping right, slow for corners and for whoever
// is in front of them... unless they are one of the many bad drivers on campus.
import * as THREE from 'three';
import { ROADS, CLASSES } from './data/roads.js';
import { makeCar, makeCart } from './vehicles.js';
import { honk, chirp, screech, thud } from './audio.js';

// speed limits by road class, m/s (25 mph ≈ 11.2 m/s)
const SPEED = { secondary: 12.5, tertiary: 11.2, residential: 9.0, unclassified: 8.0, service: 6.5, pedestrian: 3.6, footway: 3.6, path: 3.3 };
const LANE = { secondary: 2.4, tertiary: 1.9, residential: 1.7, unclassified: 1.6, service: 1.3 };

// Driver personalities. aLat: lateral acceleration they accept in a corner (m/s²); headway: following time (s);
// polite: brakes for pedestrians in front; latRate: how fast they move sideways (m/s).
export const DRIVERS = {
  normal:     { label: 'careful driver', w: 0.36, speedMul: 1.0, aLat: 2.6, headway: 1.5, accel: 2.2, brake: 6, polite: true, latRate: 0.8 },
  speeder:    { label: 'speeder', w: 0.14, speedMul: 1.75, aLat: 5.5, headway: 0.5, accel: 5.0, brake: 7, latRate: 1.2 },
  cornerCutter: { label: 'corner-taker', w: 0.12, speedMul: 1.35, aLat: 11, headway: 0.8, accel: 4.0, brake: 6, latRate: 2.5 },
  swerver:    { label: 'swerver', w: 0.12, speedMul: 1.2, aLat: 4.0, headway: 0.9, accel: 3.5, brake: 6, latRate: 3.5 },
  charger:    { label: 'road rager', w: 0.1, speedMul: 1.25, aLat: 4.5, headway: 0.6, accel: 6.0, brake: 7, latRate: 2.2 },
  weaver:     { label: 'drunk driver', w: 0.08, speedMul: 1.1, aLat: 4.0, headway: 0.7, accel: 3.0, brake: 7, latRate: 1.6 },
  distracted: { label: 'texting driver', w: 0.08, speedMul: 1.05, aLat: 3.5, headway: 0.4, accel: 2.5, brake: 5, latRate: 0.6 },
};
const CART_DRIVER = { label: 'accessibility cart', speedMul: 1.0, aLat: 1.6, headway: 1.8, accel: 1.2, brake: 3.5, polite: true, latRate: 0.5 };

function rng(seed) {   // mulberry32: deterministic, so a page load always starts the same way
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeGraph(G) {
  const edges = G.edges.map(([a, b, flags, cls, inner]) => {
    const pts = [G.nodes[a]];
    for (let i = 0; i < inner.length; i += 2) pts.push([inner[i], inner[i + 1]]);
    pts.push(G.nodes[b]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1], mid = pts[Math.floor(pts.length / 2)];
    return { a, b, oneway: !!(flags & 1), cls: CLASSES[cls], pts, cum, len, mx: mid[0], mz: mid[1] };
  });
  const out = G.nodes.map(() => []);
  edges.forEach((e, i) => { out[e.a].push({ e: i, dir: 1 }); if (!e.oneway) out[e.b].push({ e: i, dir: -1 }); });
  return { nodes: G.nodes, edges, out };
}

// point and unit tangent at distance s along edge e travelled in direction dir
const _p = { x: 0, z: 0, tx: 1, tz: 0 };
function pointAt(e, dir, s, o = _p) {
  let d = dir > 0 ? s : e.len - s;
  d = clamp(d, 0, e.len);
  const c = e.cum;
  let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= d) lo = m; else hi = m; }
  const p0 = e.pts[lo], p1 = e.pts[hi], seg = c[hi] - c[lo] || 1, u = (d - c[lo]) / seg;
  o.x = p0[0] + (p1[0] - p0[0]) * u; o.z = p0[1] + (p1[1] - p0[1]) * u;
  o.tx = (p1[0] - p0[0]) / seg * dir; o.tz = (p1[1] - p0[1]) / seg * dir;
  return o;
}

export function createTraffic(B, ground, { cars = 46, carts = 8, onHit, onCloseCall, onSpawnNear } = {}) {
  const rand = rng(20261205);
  const carG = makeGraph(ROADS.car), cartG = makeGraph(ROADS.cart);
  const root = new THREE.Group(); root.name = 'traffic';
  B.scene.add(root);
  const vehicles = [];
  const player = { active: false, x: 0, z: 0, y: 0 };

  const pickDriver = (r = rand()) => {
    let acc = 0;
    for (const [k, d] of Object.entries(DRIVERS)) { acc += d.w; if (r < acc) return k; }
    return 'normal';
  };

  function chooseNext(G, v) {
    const e = G.edges[v.edge], end = v.dir > 0 ? e.b : e.a;
    const opts = G.out[end].filter((o) => !(o.e === v.edge && o.dir === -v.dir));
    if (opts.length) {
      // prefer going roughly straight on; bad drivers are less picky
      const t = pointAt(e, v.dir, e.len - 0.01, {});
      const scored = opts.map((o) => { const n = pointAt(G.edges[o.e], o.dir, 0.01, {}); return { o, w: 1.2 + (t.tx * n.tx + t.tz * n.tz) }; });
      let sum = scored.reduce((a, b) => a + b.w, 0), r = rand() * sum;
      for (const s of scored) { r -= s.w; if (r <= 0) return s.o; }
      return scored[0].o;
    }
    return e.oneway ? null : { e: v.edge, dir: -v.dir };   // dead end: turn round (or respawn on a one-way)
  }

  function place(v, edge, dir, s) {
    const G = v.G;
    v.edge = edge; v.dir = dir; v.s = s;
    v.next = chooseNext(G, v);
    const e = G.edges[edge];
    v.lane = v.isCart ? 0.7 : (e.oneway ? 0 : LANE[e.cls] ?? 1.5);
    v.lat = v.lane; v.latTarget = v.lane;
    const p = pointAt(e, dir, s);
    v.x = p.x - p.tz * v.lat; v.z = p.z + p.tx * v.lat;
    v.yaw = Math.atan2(-p.tz, p.tx);
    v.y = ground.height(v.x, v.z);
    v.speed = (SPEED[e.cls] ?? 6) * 0.6;
    v.pitch = 0; v.roll = 0; v.slip = 0;
    v.drift = 0; v.state = 0; v.timer = 2 + rand() * 8;
  }

  function setDriver(v, kind) {
    v.kind = kind; v.D = v.isCart ? CART_DRIVER : DRIVERS[kind];
    v.mood = 0.9 + rand() * 0.2;
    v.phase = rand() * 100;
  }

  function spawnRandom(v, near = null, minD = 0, maxD = Infinity) {
    const G = v.G;
    for (let tries = 0; tries < 200; tries++) {
      // longer edges are likelier, as if spawned per metre of road
      const e = Math.floor(rand() * G.edges.length), E = G.edges[e];
      if (rand() * 120 > E.len + 10) continue;
      if (v.isCart && !near && Math.hypot(E.mx, E.mz) > 420) continue;   // carts start on central campus
      if (near) { const d = Math.hypot(E.mx - near.x, E.mz - near.z); if (d < minD || d > maxD) continue; }
      const dir = E.oneway || rand() < 0.5 ? 1 : -1, s = rand() * E.len;
      const p = pointAt(E, dir, s, {});
      if (vehicles.some((o) => o !== v && Math.hypot(o.x - p.x, o.z - p.z) < 14)) continue;
      place(v, e, dir, s);
      return true;
    }
    return false;
  }

  for (let i = 0; i < cars + carts; i++) {
    const isCart = i >= cars;
    const m = isCart ? makeCart(rand) : makeCar(rand);
    const v = { ...m, isCart, G: isCart ? cartG : carG, id: i, hitCool: 0, closeCool: 0, honkCool: 0, closest: 99 };
    v.group.rotation.order = 'YZX';
    setDriver(v, isCart ? 'cart' : pickDriver());
    spawnRandom(v);
    root.add(v.group);
    vehicles.push(v);
  }

  // scratch
  const ahead = {}, ahead2 = {};
  function lookAhead(v, dist, o) {
    const G = v.G, e = G.edges[v.edge];
    if (v.s + dist <= e.len || !v.next) return pointAt(e, v.dir, Math.min(v.s + dist, e.len), o);
    const n = G.edges[v.next.e];
    return pointAt(n, v.next.dir, Math.min(v.s + dist - e.len, n.len), o);
  }

  function stepVehicle(v, dt, t) {
    const G = v.G, D = v.D, e = G.edges[v.edge];
    const hx = Math.cos(v.yaw), hz = -Math.sin(v.yaw), rx = -hz, rz = hx;
    let limit = (SPEED[e.cls] ?? 6) * D.speedMul * v.mood;
    if (v.isCart) limit = Math.min(limit, e.cls === 'service' || SPEED[e.cls] > 4 ? 4.6 : 3.6);

    // corner speed: compare the heading now with the heading a little way down the road
    const here = pointAt(e, v.dir, v.s, {});
    const look = clamp(v.speed * 1.4, 6, 28);
    const a1 = lookAhead(v, look, ahead);
    const cosA = clamp(here.tx * a1.tx + here.tz * a1.tz, -1, 1), turn = Math.acos(cosA);
    const R = look / Math.max(turn, 0.02);
    const turnSign = Math.sign(a1.tx * (-here.tz) + a1.tz * here.tx);   // > 0: the road bends right
    let target = Math.min(limit, Math.sqrt(D.aLat * R));
    const nearEnd = e.len - v.s;
    if (v.next && v.next.e === v.edge && nearEnd < 12) target = Math.min(target, 2.5);   // U-turn
    if (!v.next && nearEnd < 15) target = Math.min(target, Math.max(2, nearEnd * 0.4));   // one-way dead end (map edge): leave there

    // the player, in this vehicle's frame
    const pdx = player.x - v.x, pdz = player.z - v.z;
    const plx = pdx * hx + pdz * hz, plz = pdx * rx + pdz * rz, pd = Math.hypot(pdx, pdz);
    const seesPlayer = player.active && Math.abs(player.y - v.y) < 4;

    let latTarget = v.lane;
    v.timer -= dt;
    switch (v.kind) {
      case 'swerver':
        if (seesPlayer && pd < 38 && plx > 2 && Math.abs(plz) < 14) {
          latTarget = clamp(v.lat + plz, -7, 7);
          target = Math.max(target, limit * 1.15);
          if (!v.state) { v.state = 1; if (pd < 30) honk(vol(pd), 1.05); }
        } else v.state = 0;
        break;
      case 'charger':
        if (seesPlayer && pd < 60 && plx > 4 && Math.abs(plz) < 22) {
          target = Math.max(target, limit * 1.9);
          latTarget = clamp(v.lat + plz * 0.6, -5, 5);
          if (v.honkCool <= 0 && pd < 35) { honk(vol(pd), 0.9, 0.9); v.honkCool = 2.5; }
        }
        break;
      case 'weaver':
        latTarget = v.lane + 1.9 * Math.sin(t * 0.7 + v.phase) + 0.6 * Math.sin(t * 2.3 + v.phase * 2);
        target *= 1 + 0.35 * Math.sin(t * 0.25 + v.phase);
        if (v.timer < 0) { v.state = v.state ? 0 : 1; v.timer = v.state ? 1.2 : 5 + rand() * 8; if (v.state && v.speed > 6) screech(vol(pd) * 0.6, 0.5); }
        if (v.state) target = 1.5;   // sudden stop for no reason
        break;
      case 'distracted':
        // eyes on the phone: drifts out of lane, then jerks back
        v.drift = clamp(v.drift + (rand() - 0.5) * dt * 3 + Math.sign(v.drift || 1) * dt * 0.35, -4, 4);
        if (Math.abs(v.drift) > 2.6 && rand() < dt * 0.8) { v.drift *= -0.15; v.state = 0.8; }
        if (v.state > 0) v.state -= dt;
        latTarget = v.lane + v.drift;
        break;
      case 'cornerCutter': {
        // too fast for the bend: the car swings wide (and the tail steps out)
        const over = v.speed * v.speed / R - 3;
        const push = clamp(over * 0.4, 0, 4.5);
        latTarget = v.lane - turnSign * push;
        v.slip += ((push > 0.8 ? -turnSign * push * 0.07 : 0) - v.slip) * Math.min(1, dt * 4);
        if (push > 2.5 && v.honkCool <= 0) { screech(vol(pd), 0.8); v.honkCool = 3; }
        break;
      }
      default:
        break;
    }

    // following the vehicle in front (bad drivers tailgate)
    let gap = Infinity;
    for (const o of vehicles) {
      if (o === v) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (dx * dx + dz * dz > 2500) continue;
      const lx = dx * hx + dz * hz, lz = dx * rx + dz * rz;
      if (lx > 0 && Math.abs(lz) < (v.W + o.W) * 0.5 + 0.3) gap = Math.min(gap, lx - (v.L + o.L) * 0.5);
    }
    if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - 1.5) / D.headway));
    // careful drivers and carts stop for people in front of them
    if (D.polite && seesPlayer && plx > 0 && plx < 6 + v.speed * 2.2 && Math.abs(plz) < v.W / 2 + 1.1) {
      target = Math.min(target, Math.max(0, (plx - v.L / 2 - 2.5) / 1.2));
      if (v.isCart && v.honkCool <= 0 && plx < 9) { chirp(vol(pd)); v.honkCool = 3; }
    }

    // speed and sideways motion
    const was = v.speed;
    if (target > v.speed) v.speed = Math.min(target, v.speed + D.accel * dt);
    else v.speed = Math.max(target, v.speed - D.brake * dt);
    v.brakeOn = v.speed < was - 0.5 * dt;
    if (v.brake) v.brake.visible = v.brakeOn;
    const rate = (v.kind === 'distracted' && v.state > 0 ? 3 : D.latRate) * dt;
    v.lat += clamp(latTarget - v.lat, -rate, rate);

    // advance along the graph
    v.s += v.speed * dt;
    let guard = 0;
    while (v.s > G.edges[v.edge].len && guard++ < 4) {
      const over = v.s - G.edges[v.edge].len;
      if (!v.next) { respawnFar(v); return; }
      v.edge = v.next.e; v.dir = v.next.dir; v.s = over;
      const ne = G.edges[v.edge];
      v.lane = v.isCart ? 0.7 : (ne.oneway ? 0 : LANE[ne.cls] ?? 1.5);
      v.next = chooseNext(G, v);
    }

    // world pose
    const p = pointAt(G.edges[v.edge], v.dir, v.s, {});
    const nx = p.x - p.tz * v.lat, nz = p.z + p.tx * v.lat;
    const mdx = nx - v.x, mdz = nz - v.z, md = Math.hypot(mdx, mdz);
    const prevYaw = v.yaw;
    if (md > 1e-4) {
      const want = Math.atan2(-mdz, mdx);
      let dy = want - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      v.yaw += dy * Math.min(1, dt * 10);
    }
    v.x = nx; v.z = nz;
    const yawRate = Math.atan2(Math.sin(v.yaw - prevYaw), Math.cos(v.yaw - prevYaw)) / Math.max(dt, 1e-3);
    v.y = ground.height(v.x, v.z, v.y);
    if ((v.id + Math.floor(t * 30)) % 2 === 0) {   // slope: every other frame is plenty
      const fx = v.x + Math.cos(v.yaw) * v.wb / 2, fz = v.z - Math.sin(v.yaw) * v.wb / 2;
      const bx = v.x - Math.cos(v.yaw) * v.wb / 2, bz = v.z + Math.sin(v.yaw) * v.wb / 2;
      const hf = ground.height(fx, fz, v.y + 0.3), hb = ground.height(bx, bz, v.y + 0.3);
      v.pitch += (Math.atan2(hf - hb, v.wb) - v.pitch) * 0.5;
      v.y = Math.max(v.y, (hf + hb) / 2 - 0.05);
    }
    const rollT = clamp(yawRate * v.speed * 0.012, -0.12, 0.12);
    v.roll += (rollT - v.roll) * Math.min(1, dt * 6);
    v.group.position.set(v.x, v.y, v.z);
    v.group.rotation.set(v.roll, v.yaw + v.slip, v.pitch);
    if (v.beacon) {
      const on = v.speed > 0.3 && Math.sin(t * 9 + v.phase) > 0.3;
      v.beacon.material.emissiveIntensity = on ? 2.2 : 0.05;
    }
    v.honkCool -= dt; v.hitCool -= dt; v.closeCool -= dt;

    // honk at pedestrians in the way (bad drivers lean on it)
    if (seesPlayer && !v.isCart && v.honkCool <= 0 && plx > 3 && plx < 25 && Math.abs(plz) < 2.5 && v.speed > 4) {
      if (v.kind !== 'normal' || rand() < 0.3) { honk(vol(pd), v.kind === 'normal' ? 1.1 : 0.95, v.kind === 'normal' ? 0.25 : 0.6); }
      v.honkCool = 3 + rand() * 3;
    }
    collidePlayer(v, plx, plz, pd);
  }

  const vol = (d) => { const k = clamp(1 - d / 70, 0, 1); return k * k; };

  function collidePlayer(v, plx, plz, pd) {
    if (!player.active || pd > 8) return;
    const feet = B.walkState.feetY;
    if (feet > v.y + 2.2 || feet < v.y - 1.2) return;
    const hl = v.L / 2 + 0.3, hw = v.W / 2 + 0.3;
    if (Math.abs(plx) < hl && Math.abs(plz) < hw) {
      const hx = Math.cos(v.yaw), hz = -Math.sin(v.yaw), rx = -hz, rz = hx;
      if (v.speed > 2 && v.hitCool <= 0) {
        // knocked down the road and off your feet
        v.hitCool = 1.5; v.closeCool = 3;
        const side = plz >= 0 ? 1 : -1, k = clamp(v.speed * 0.22, 1.2, 4);
        B.camera.position.x += (hx * 0.6 + rx * side * 0.8) * k;
        B.camera.position.z += (hz * 0.6 + rz * side * 0.8) * k;
        B.walkState.velY = clamp(2 + v.speed * 0.25, 2, 6.5); B.walkState.grounded = false;
        thud(clamp(v.speed / 12, 0.4, 1));
        onHit?.({ kind: v.kind, label: v.D.label, speed: v.speed });
      } else {
        // a slow or stopped vehicle is solid: step out of it sideways
        const side = plz >= 0 ? 1 : -1, push = hw - Math.abs(plz);
        B.camera.position.x += rx * side * push; B.camera.position.z += rz * side * push;
      }
    } else if (v.speed > 6 && v.closeCool <= 0 && Math.abs(plx) < v.L / 2 && Math.abs(plz) < v.W / 2 + 1.4) {
      v.closeCool = 3;
      onCloseCall?.({ kind: v.kind, label: v.D.label, speed: v.speed });
    }
  }

  // keep the action around the player: vehicles far away reappear out of sight near them
  function respawnFar(v) {
    if (player.active && spawnRandom(v, player, 90, 190)) return;
    spawnRandom(v);
  }
  let rebalance = 0;
  function rebalanceNear(dt) {
    rebalance -= dt;
    if (rebalance > 0 || !player.active) return;
    rebalance = 1.5;
    for (const isCart of [false, true]) {
      const pool = vehicles.filter((v) => v.isCart === isCart);
      const near = pool.filter((v) => Math.hypot(v.x - player.x, v.z - player.z) < (isCart ? 220 : 170)).length;
      if (near >= (isCart ? 3 : 14)) continue;
      const far = pool.filter((v) => Math.hypot(v.x - player.x, v.z - player.z) > 280);
      if (!far.length) continue;
      const v = far[Math.floor(rand() * far.length)];
      if (!v.isCart) setDriver(v, pickDriver());   // re-rolled: a mix of good and bad drivers
      if (spawnRandom(v, player, isCart ? 40 : 80, isCart ? 160 : 170)) onSpawnNear?.(v);
    }
  }

  let t = 0;
  return {
    vehicles, root, player,
    update(dt) {
      t += dt;
      const ws = B.walkState;
      player.active = document.getElementById('btnWalk')?.classList.contains('on') ?? false;
      player.x = B.camera.position.x; player.z = B.camera.position.z; player.y = ws.feetY;
      for (const v of vehicles) stepVehicle(v, dt, t);
      rebalanceNear(dt);
    },
  };
}
