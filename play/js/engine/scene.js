// The 3D table every game is played on: renderer, lights, reflections, camera, picking and tweens.
// Graphics quality (low / medium / high / auto) decides resolution, shadows, reflections and bloom.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { wood, felt } from './textures.js';

const QUALITY_KEY = 'ggplay_quality';

export const QUALITY = {
  low:    { label: 'Low',    pixelRatio: 1,   shadows: false, shadowSize: 0,    texture: 512,  bloom: false, physical: false, antialias: false },
  medium: { label: 'Medium', pixelRatio: 1.5, shadows: true,  shadowSize: 1024, texture: 1024, bloom: false, physical: true,  antialias: true },
  high:   { label: 'High',   pixelRatio: 2,   shadows: true,  shadowSize: 2048, texture: 1024, bloom: true,  physical: true,  antialias: true },
};

/** What "Auto" picks for this device: memory, cores and a small-screen hint. */
export function autoQuality() {
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  const saveData = navigator.connection && navigator.connection.saveData;
  if (saveData || mem <= 2 || cores <= 2) return 'low';
  if (mem >= 8 && cores >= 8 && window.devicePixelRatio >= 2) return 'high';
  return 'medium';
}

export function savedQualityChoice() {
  const v = localStorage.getItem(QUALITY_KEY);
  return v && (v === 'auto' || QUALITY[v]) ? v : 'auto';
}
export function saveQualityChoice(v) { localStorage.setItem(QUALITY_KEY, v); }
export function resolveQuality(choice = savedQualityChoice()) { return choice === 'auto' ? autoQuality() : choice; }

export class Table {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.clock = new THREE.Clock();
    this.tweens = new Set();
    this.updaters = new Set();
    this.pickables = [];
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.onPick = null;
    this.qualityName = resolveQuality();
    this.fpsSamples = [];
    this.build();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    window.addEventListener('resize', () => this.resize());
    canvasEl.addEventListener('pointerdown', e => this.pick(e));
  }

  get q() { return QUALITY[this.qualityName]; }

  build() {
    const q = this.q;
    // One renderer for the life of the page (a second WebGL context on the same canvas fails);
    // quality changes adjust its settings instead.
    if (!this.renderer) this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: q.antialias || resolveQuality() !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const prev = this.scene;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a120c');
    this.scene.fog = new THREE.Fog('#1a120c', 45, 110); // only the far edges of the room fade

    // Studio reflections from a generated room: glossy tiles and varnish catch real highlights.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = q.physical ? 0.55 : 0.4;

    if (!this.camera) {
      this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      this.camera.position.set(0, 9.5, 8.5);
      this.camera.lookAt(0, 0, 0.6);
    }

    // Warm key light (casts the shadows), cool fill, soft room light.
    const key = new THREE.DirectionalLight('#ffe6c2', 2.4);
    key.position.set(-4, 10, 5);
    key.castShadow = q.shadows;
    if (q.shadows) {
      key.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      key.shadow.camera.left = -8; key.shadow.camera.right = 8; key.shadow.camera.top = 8; key.shadow.camera.bottom = -8;
      key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
      key.shadow.radius = 4;
    }
    this.scene.add(key);
    const fill = new THREE.DirectionalLight('#a9c4ff', 0.5);
    fill.position.set(6, 5, -4);
    this.scene.add(fill);
    this.scene.add(new THREE.HemisphereLight('#fff3dd', '#2a1a0e', 0.35));

    // The table: varnished walnut rim around a felt playing surface.
    const tw = wood(q.texture, { light: '#8a5a32', dark: '#3b2111', seed: 5 });
    tw.map.repeat.set(2, 2); tw.roughnessMap.repeat.set(2, 2); tw.bumpMap.repeat.set(2, 2);
    const woodMat = q.physical
      ? new THREE.MeshPhysicalMaterial({ map: tw.map, roughnessMap: tw.roughnessMap, bumpMap: tw.bumpMap, bumpScale: 0.6, roughness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.18 })
      : new THREE.MeshStandardMaterial({ map: tw.map, roughness: 0.5 });
    const rim = new THREE.Mesh(new THREE.BoxGeometry(22, 0.6, 18), woodMat);
    rim.position.y = -0.31;
    rim.receiveShadow = true;
    this.scene.add(rim);
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(19, 15), new THREE.MeshStandardMaterial({ map: felt(q.texture >= 1024 ? 512 : 256), roughness: 0.95, metalness: 0 }));
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.001;
    surface.receiveShadow = true;
    this.scene.add(surface);
    this.woodMaterial = woodMat;

    // The game's own things live in `stage`; moving it between quality changes keeps the game going.
    this.stage = prev && this.stage ? this.stage : new THREE.Group();
    this.scene.add(this.stage);
    // Pieces already on the table recompile for the new shadow setting.
    this.stage.traverse(o => { if (o.isMesh) { o.castShadow = q.shadows; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m) m.needsUpdate = true; }); } });

    this.composer = null;
    if (q.bloom) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.14, 0.35, 0.985));
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  /** Switch graphics quality on the fly (the game keeps its state). */
  setQuality(choice) {
    saveQualityChoice(choice);
    const name = resolveQuality(choice);
    if (name === this.qualityName && this.renderer) return;
    this.qualityName = name;
    this.build();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 44 : 38;
    this.camera.updateProjectionMatrix();
    // Keep the current play area fitting the screen (portrait phones pull back).
    if (this._shot && !this._framing) {
      const p = this.fitted(this._shot);
      this.camera.position.copy(p);
      this.camera.lookAt(this._look);
    }
  }

  /** Where the camera goes so a play area `fitWidth` wide (around `target`) fits the screen width. */
  fitted({ position, target, fitWidth }) {
    const pos = new THREE.Vector3(...position), tgt = new THREE.Vector3(...target);
    const dir = pos.clone().sub(tgt), base = dir.length();
    dir.normalize();
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect);
    const need = fitWidth ? (fitWidth / 2) / Math.tan(hfov / 2) * 1.06 : base;
    return tgt.clone().add(dir.multiplyScalar(Math.max(base, need)));
  }

  /** Point the camera at a game's play area. `fitWidth`: how wide the area is, so it always fits. */
  async frame(position, target, ms = 900, fitWidth = 0) {
    this._shot = { position, target, fitWidth };
    const from = this.camera.position.clone(), to = this.fitted(this._shot);
    const look0 = this._look || new THREE.Vector3(0, 0, 0.6), look1 = new THREE.Vector3(...target);
    this._look = look1.clone();
    this._framing = true;
    await this.tween(ms, t => {
      this.camera.position.lerpVectors(from, to, t);
      this.camera.lookAt(new THREE.Vector3().lerpVectors(look0, look1, t));
    });
    this._framing = false;
  }

  add(obj) {
    obj.traverse(o => { if (o.isMesh) { o.castShadow = this.q.shadows; o.receiveShadow = true; } });
    this.stage.add(obj);
    return obj;
  }

  clear() {
    for (const tw of this.tweens) tw.cancelled = true;
    this.tweens.clear();
    this._framing = false;
    this.updaters.clear();
    this.pickables = [];
    this.onPick = null;
    while (this.stage.children.length) {
      const c = this.stage.children.pop();
      c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
  }

  /** Eased animation: fn(t) with t from 0 to 1. Resolves when done. */
  tween(ms, fn, ease = t => 1 - Math.pow(1 - t, 3)) {
    return new Promise(resolve => {
      const tw = { start: performance.now(), ms, fn, ease, resolve, cancelled: false };
      this.tweens.add(tw);
    });
  }

  /** Smoothly move an object to a position (and optional y-rotation). */
  moveTo(obj, pos, ms = 260, { arc = 0, rotY = null } = {}) {
    const from = obj.position.clone(), to = new THREE.Vector3(...pos), r0 = obj.rotation.y;
    return this.tween(ms, t => {
      obj.position.lerpVectors(from, to, t);
      if (arc) obj.position.y += Math.sin(t * Math.PI) * arc;
      if (rotY !== null) obj.rotation.y = r0 + (rotY - r0) * t;
    });
  }

  pick(e) {
    if (!this.onPick || !this.pickables.length) return;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, true)[0];
    if (!hit) return;
    let o = hit.object;
    while (o && !o.userData.pick) o = o.parent;
    if (o) this.onPick(o, e, hit);
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = this.clock.getDelta();
    for (const tw of [...this.tweens]) {
      if (tw.cancelled) { this.tweens.delete(tw); continue; }
      const t = Math.min(1, (now - tw.start) / tw.ms);
      tw.fn(tw.ease(t));
      if (t >= 1) { this.tweens.delete(tw); tw.resolve(); }
    }
    for (const u of this.updaters) u(dt, now);
    if (document.hidden) return;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    // "Auto": a phone that can't keep up steps down a level once (after a few seconds of play).
    if (savedQualityChoice() === 'auto' && dt > 0) {
      this.fpsSamples.push(1 / dt);
      if (this.fpsSamples.length > 240) {
        const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
        this.fpsSamples = [];
        if (avg < 32 && this.qualityName !== 'low') {
          this.qualityName = this.qualityName === 'high' ? 'medium' : 'low';
          this.build();
        }
      }
    }
  }
}
