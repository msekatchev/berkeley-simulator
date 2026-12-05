// Vehicle models: moving cars (reusing the low-poly body shapes of Alain's parked cars) and the
// campus accessibility shuttle carts. Frame: +x = front, y up, z = across (right side = +z).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { carGeometries, CAR_TYPES } from '../playground/berkeley/landmarks/streets/vehicles.js';

export const CAR_TYPE_NAMES = ['sedan', 'sedan', 'hatch', 'suv', 'suv', 'van', 'pickup'];
const PAINT = [0xf2f2f0, 0x1b1c1f, 0x9ea3a8, 0x5d6166, 0x2a3f66, 0x7a1d1d, 0xb8b2a4, 0x24452f, 0xc9c6bf, 0x3b5a7a, 0xd8a31c, 0x8b8f93];

const vertexMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
const cartMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const brakeMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffa21a, emissive: 0xff8a00, emissiveIntensity: 0, roughness: 0.3 });

// soft round shadow under a vehicle (the map's shadow map is only redrawn on change, so moving things use a blob)
let blobTex = null;
function blobMaterial() {
  if (!blobTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(0.6, 'rgba(0,0,0,0.35)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    blobTex = new THREE.CanvasTexture(c);
  }
  return new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
}
const blobMat = blobMaterial();
function blob(L, W) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.15, W * 1.35).rotateX(-Math.PI / 2), blobMat);
  m.position.y = 0.04; m.renderOrder = 1; m.name = 'shadow';
  return m;
}

// a coloured box (non-indexed, with a vertex colour attribute) for merging
function box(w, h, d, x, y, z, color, { rx = 0, ry = 0, rz = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  return paint(g, color);
}
function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function cylinder(r, len, x, y, z, color, seg = 10) {   // axis along z
  const g = new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).toNonIndexed();
  g.translate(x, y, z);
  return paint(g, color);
}

const carGeoCache = new Map();
export function makeCar(rand) {
  const type = CAR_TYPE_NAMES[Math.floor(rand() * CAR_TYPE_NAMES.length)];
  const T = CAR_TYPES[type];
  if (!carGeoCache.has(type)) carGeoCache.set(type, carGeometries(type));
  const { body, dark } = carGeoCache.get(type);
  const b = paint(body.clone(), PAINT[Math.floor(rand() * PAINT.length)]);
  const d = dark.clone();
  if (!d.attributes.color) paint(d, 0x111111);
  const g = mergeGeometries([b, d]);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(g, vertexMat); mesh.name = 'body';
  group.add(mesh, blob(T.L, T.W));

  // head and tail lamps (unlit, so they read at night), and brake lamps that light up when braking
  const hl = T.L / 2 + 0.03, y = T.y1 - 0.17, zw = T.W / 2 - 0.32;
  const lamps = mergeGeometries([
    box(0.04, 0.1, 0.32, hl, y, zw, 0xfff4d6), box(0.04, 0.1, 0.32, hl, y, -zw, 0xfff4d6),
    box(0.04, 0.1, 0.3, -hl, y, zw, 0x5a0d0a), box(0.04, 0.1, 0.3, -hl, y, -zw, 0x5a0d0a),
  ]);
  group.add(new THREE.Mesh(lamps, lightMat));
  const brake = new THREE.Mesh(mergeGeometries([box(0.05, 0.11, 0.3, -hl - 0.01, y, zw, 0xffffff), box(0.05, 0.11, 0.3, -hl - 0.01, y, -zw, 0xffffff)]), brakeMat);
  brake.visible = false; brake.name = 'brake';
  group.add(brake);
  return { group, brake, L: T.L, W: T.W, wb: T.wb, type };
}

// the International Symbol of Access, white on blue, for the cart's panels
let isaTex = null;
function accessSymbol() {
  if (isaTex) return isaTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#1f5fbf'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 11; g.lineCap = 'round';
  g.beginPath(); g.arc(58, 22, 10, 0, Math.PI * 2); g.fill();                                // head
  g.beginPath(); g.moveTo(56, 38); g.lineTo(54, 74); g.lineTo(84, 74); g.lineTo(96, 104); g.stroke();   // body, seat, leg
  g.beginPath(); g.moveTo(55, 52); g.lineTo(80, 52); g.stroke();                              // arm
  g.lineWidth = 9; g.beginPath(); g.arc(56, 84, 28, -0.25 * Math.PI, 1.05 * Math.PI); g.stroke();       // wheel
  isaTex = new THREE.CanvasTexture(c); isaTex.colorSpace = THREE.SRGBColorSpace;
  return isaTex;
}

const SHIRTS = [0x2b4c7e, 0xc0392b, 0x2e7d4f, 0xf1c40f, 0x6c3483, 0x34495e, 0xe67e22, 0xecf0f1, 0x1abc9c];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0x5c3a21];
function person(x, z, facing, rand) {   // a seated figure; facing +1 = forward, -1 = backward
  const shirt = SHIRTS[Math.floor(rand() * SHIRTS.length)], skin = SKIN[Math.floor(rand() * SKIN.length)];
  const pants = rand() < 0.5 ? 0x22303f : 0x3d3d3d;
  return [
    box(0.26, 0.5, 0.38, x - facing * 0.05, 1.08, z, shirt),
    box(0.42, 0.16, 0.34, x + facing * 0.15, 0.86, z, pants),
    box(0.14, 0.42, 0.3, x + facing * 0.36, 0.62, z, pants),
    box(0.2, 0.22, 0.2, x - facing * 0.03, 1.48, z, skin),
    box(0.22, 0.07, 0.22, x - facing * 0.04, 1.62, z, rand() < 0.5 ? 0x2b1d14 : 0x111111),
  ];
}

export function makeCart(rand) {
  const WHITE = 0xf3f4f2, BLUE = 0x1f5fbf, NAVY = 0x1c2638, DARK = 0x2a2d31, GLASS = 0x9fb6c4, TYRE = 0x1d1f22, CHROME = 0x9a9ea3;
  const L = 3.4, W = 1.36, parts = [];
  // chassis and body
  parts.push(box(3.2, 0.2, 1.3, 0, 0.36, 0, DARK));
  parts.push(box(3.3, 0.32, 1.34, 0, 0.56, 0, WHITE));
  parts.push(box(3.32, 0.1, 1.36, 0, 0.66, 0, BLUE));                       // stripe
  parts.push(box(0.62, 0.62, 1.32, 1.36, 0.92, 0, WHITE));                   // front cowl
  parts.push(box(0.3, 0.14, 1.22, 1.0, 1.12, 0, DARK));                      // dashboard
  parts.push(box(0.05, 0.05, 0.36, 1.68, 0.72, 0, CHROME));                  // bumper
  parts.push(box(0.04, 0.95, 1.24, 1.22, 1.68, 0, GLASS, { rz: -0.12 }));    // windscreen
  parts.push(box(3.45, 0.07, 1.46, -0.05, 2.18, 0, WHITE));                  // roof
  parts.push(box(3.45, 0.1, 1.48, -0.05, 2.12, 0, BLUE));                    // roof edge
  for (const px of [1.28, -1.62]) for (const pz of [0.64, -0.64]) parts.push(box(0.06, 1.1, 0.06, px, 1.6, pz, DARK));
  // three rows of seats: driver + passenger, middle, rear-facing back row (room for a folded chair behind)
  for (const [sx, f] of [[0.45, 1], [-0.45, 1], [-1.2, -1]]) {
    parts.push(box(0.5, 0.12, 1.2, sx, 0.8, 0, NAVY));
    parts.push(box(0.1, 0.52, 1.2, sx - f * 0.27, 1.08, 0, NAVY));
  }
  parts.push(box(0.34, 0.08, 1.2, -1.75, 0.4, 0, DARK));                     // rear step
  parts.push(paint(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 12).toNonIndexed().rotateZ(Math.PI / 2 - 0.55).translate(0.86, 1.24, -0.32), DARK));   // steering wheel
  for (const wx of [1.12, -1.12]) for (const wz of [0.6, -0.6]) {
    parts.push(cylinder(0.24, 0.2, wx, 0.24, wz, TYRE, 12));
    parts.push(cylinder(0.12, 0.21, wx, 0.24, wz, CHROME, 8));
  }
  // driver (left seat, as in the US) and a few riders
  parts.push(...person(0.45, -0.32, 1, rand));
  const seats = [[0.45, 0.32, 1], [-0.45, -0.32, 1], [-0.45, 0.32, 1], [-1.2, -0.32, -1], [-1.2, 0.32, -1]];
  for (const [sx, sz, f] of seats) if (rand() < 0.45) parts.push(...person(sx, sz, f, rand));

  const group = new THREE.Group();
  group.add(new THREE.Mesh(mergeGeometries(parts), cartMat), blob(L, W));
  // access symbol on both sides of the cowl and on the front
  const symMat = new THREE.MeshStandardMaterial({ map: accessSymbol(), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  const sym = new THREE.PlaneGeometry(0.42, 0.42);
  for (const s of [1, -1]) { const m = new THREE.Mesh(sym, symMat); m.position.set(1.36, 0.95, s * 0.675); m.rotation.y = s > 0 ? 0 : Math.PI; group.add(m); }
  const front = new THREE.Mesh(sym, symMat); front.position.set(1.68, 0.98, 0); front.rotation.y = Math.PI / 2; group.add(front);
  // headlamps and the amber roof beacon (it flashes while driving)
  group.add(new THREE.Mesh(mergeGeometries([box(0.03, 0.1, 0.18, 1.68, 0.98, 0.45, 0xfff4d6), box(0.03, 0.1, 0.18, 1.68, 0.98, -0.45, 0xfff4d6),
    box(0.03, 0.08, 0.14, -1.66, 0.62, 0.5, 0x5a0d0a), box(0.03, 0.08, 0.14, -1.66, 0.62, -0.5, 0x5a0d0a)]), lightMat));
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.14, 10), beaconMat.clone());
  beacon.position.set(0.6, 2.29, 0);
  group.add(beacon);
  return { group, beacon, L, W, wb: 2.24, type: 'cart' };
}
