// Shared 3D pieces: glossy ivory letter tiles, wooden racks, dice and pawns.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { letterFace, wood } from './textures.js';

import { LETTER_POINTS } from '../data/letters.js';
export { LETTER_POINTS };

const TILE = 0.9;
let tileGeo = null, faceGeo = null;
const bodyMats = {};

function bodyMaterial(physical, tint = '#f3e7cc') {
  const k = tint + physical;
  if (!bodyMats[k]) {
    bodyMats[k] = physical
      ? new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.3, sheenColor: '#fff6e0' })
      : new THREE.MeshStandardMaterial({ color: tint, roughness: 0.4 });
  }
  return bodyMats[k];
}

/** A letter tile. userData: { pick: true, letter, kind: 'tile' }. */
export function makeTile(letter, { physical = true, points = LETTER_POINTS[letter] ?? 0, tint } = {}) {
  tileGeo = tileGeo || new RoundedBoxGeometry(TILE, 0.28, TILE, 4, 0.09);
  faceGeo = faceGeo || new THREE.PlaneGeometry(TILE * 0.86, TILE * 0.86);
  const g = new THREE.Group();
  const body = new THREE.Mesh(tileGeo, bodyMaterial(physical, tint));
  g.add(body);
  const faceMat = new THREE.MeshPhysicalMaterial({ map: letterFace(letter, points), roughness: 0.3, clearcoat: physical ? 1 : 0, clearcoatRoughness: 0.08 });
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.rotation.x = -Math.PI / 2;
  face.position.y = 0.141;
  g.add(face);
  g.userData = { pick: true, kind: 'tile', letter, points };
  return g;
}

/** Light up a tile (selected / correct / wrong). */
export function glow(tile, color = null) {
  const face = tile.children[1];
  if (!face) return;
  face.material.emissive = new THREE.Color(color || '#000000');
  face.material.emissiveIntensity = color ? 0.35 : 0;
}

/** A varnished wooden rack that holds tiles. */
export function makeRack(width = 7.4, { physical = true, quality = 1024 } = {}) {
  const tw = wood(Math.min(512, quality), { light: '#c58b52', dark: '#6b3d1d', seed: 21, stretch: 4 });
  const mat = physical
    ? new THREE.MeshPhysicalMaterial({ map: tw.map, bumpMap: tw.bumpMap, bumpScale: 0.4, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.12 })
    : new THREE.MeshStandardMaterial({ map: tw.map, roughness: 0.5 });
  const g = new THREE.Group();
  const base = new THREE.Mesh(new RoundedBoxGeometry(width, 0.3, 1.5, 3, 0.1), mat);
  base.position.y = 0.15;
  const lip = new THREE.Mesh(new RoundedBoxGeometry(width, 0.55, 0.28, 3, 0.1), mat);
  lip.position.set(0, 0.32, -0.62);
  g.add(base, lip);
  return g;
}

/** A pip die (1-6) with rounded edges. */
export function makeDie({ physical = true, color = '#fbf6ea' } = {}) {
  const size = 0.8;
  const geo = new RoundedBoxGeometry(size, size, size, 5, 0.12);
  const faces = [];
  const pipLayouts = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z. Opposite faces add to 7.
  const order = [3, 4, 1, 6, 2, 5];
  for (const n of order) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 128, 128);
    x.fillStyle = n === 1 ? '#9b1c1c' : '#1d1d1d';
    for (const [px, py] of pipLayouts[n]) { x.beginPath(); x.arc(64 + px * 32, 64 + py * 32, n === 1 ? 17 : 12, 0, Math.PI * 2); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    faces.push(physical ? new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }) : new THREE.MeshStandardMaterial({ map: t, roughness: 0.3 }));
  }
  const die = new THREE.Mesh(geo, faces);
  die.userData.order = order;
  return die;
}

/** Rotation that shows face `n` on top. */
export function dieRotationFor(n) {
  // +y shows 1 at rest (order index 2). Rotate the wanted face to +y.
  const map = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2] };
  return map[n];
}

/** A glossy game pawn in a player's colour. */
export function makePawn(color, { physical = true } = {}) {
  const mat = physical
    ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.3 });
  const pts = [[0, 0], [0.32, 0], [0.34, 0.06], [0.22, 0.14], [0.16, 0.5], [0.12, 0.62], [0.2, 0.7], [0.14, 0.78], [0, 0.8]].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), mat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 16), mat);
  head.position.y = 0.9;
  const g = new THREE.Group();
  g.add(body, head);
  return g;
}
