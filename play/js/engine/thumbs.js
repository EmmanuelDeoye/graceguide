// Box art for the lobby: each game's real 3D pieces, rendered once into a small picture.
// (Skipped on Low graphics: the boxes keep their simple icons.)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeTile, makeDie, makePawn, dieRotationFor } from './pieces.js';

let cache = null;

export async function boxArt() {
  if (cache) return cache;
  const canvas = document.createElement('canvas');
  canvas.width = 360; canvas.height = 200;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  function shot(build, camPos, look = [0, 0, 0]) {
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = 0.6;
    const key = new THREE.DirectionalLight('#fff0d6', 2.6); key.position.set(-3, 6, 4); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key, new THREE.HemisphereLight('#fff', '#553', 0.4));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.35 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    scene.add(ground);
    const g = build();
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(g);
    const cam = new THREE.PerspectiveCamera(32, canvas.width / canvas.height, 0.1, 100);
    cam.position.set(...camPos); cam.lookAt(...look);
    renderer.render(scene, cam);
    return canvas.toDataURL('image/png');
  }

  const art = {};
  art.tray = shot(() => {
    const g = new THREE.Group();
    'GRACE'.split('').forEach((L, i) => { const t = makeTile(L); t.position.set((i - 2) * 1.0, 0.14 + Math.abs(i - 2) * 0.02, Math.abs(i - 2) * 0.25); t.rotation.y = (i - 2) * -0.12; g.add(t); });
    return g;
  }, [0, 4.2, 4.6], [0, 0, 0.2]);
  art.lab = shot(() => {
    const g = new THREE.Group();
    const pts = [[0, 0], [0.75, 0.02], [0.82, 0.12], [0.82, 0.9], [0.62, 1.3], [0.26, 1.55], [0.24, 2.2], [0.3, 2.28]].map(([x, y]) => new THREE.Vector2(x, y));
    ['#e0b04a', '#58a6e8', '#cf5c8b'].forEach((c, i) => {
      const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), new THREE.MeshPhysicalMaterial({ color: '#eaf6ff', transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
      const lq = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.04], [0.72, 0.06], [0.77, 0.14], [0.77, 0.85], [0, 0.85]].map(([x, y]) => new THREE.Vector2(x, y)), 40), new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.4, transparent: true, opacity: 0.9, clearcoat: 1 }));
      lq.scale.y = 0.4 + i * 0.25;
      const f = new THREE.Group(); f.add(lq, glass); f.position.set((i - 1) * 1.9, 0, 0); f.scale.setScalar(0.85);
      g.add(f);
    });
    return g;
  }, [0, 3.4, 6], [0, 0.9, 0]);
  art.tiles = shot(() => {
    const g = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 4), new THREE.MeshPhysicalMaterial({ color: '#efdcae', roughness: 0.5, clearcoat: 0.6 }));
    board.position.y = 0.1; g.add(board);
    [['A', -1, 0], ['M', 0, 0], ['E', 1, 0], ['N', 1, 1]].forEach(([L, x, z]) => { const t = makeTile(L); t.position.set(x, 0.34, z - 0.5); g.add(t); });
    const sq = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.9), new THREE.MeshStandardMaterial({ color: '#b4302c' })); sq.position.set(-2, 0.21, -0.5); g.add(sq);
    const sq2 = sq.clone(); sq2.material = new THREE.MeshStandardMaterial({ color: '#2a5d9f' }); sq2.position.set(2, 0.21, 0.5); g.add(sq2);
    return g;
  }, [0, 5, 4.4], [0, 0, 0]);
  art.land = shot(() => {
    const g = new THREE.Group();
    const d1 = makeDie(); d1.position.set(-0.6, 0.4, 0.3); d1.rotation.set(...dieRotationFor(5)); d1.rotation.y = 0.5; g.add(d1);
    const d2 = makeDie(); d2.position.set(0.5, 0.4, 0.6); d2.rotation.set(...dieRotationFor(6)); d2.rotation.y = -0.4; g.add(d2);
    ['#d8b13a', '#c0392b', '#2a6fdb'].forEach((c, i) => { const p = makePawn(c); p.position.set(-1.7 + i * 0.6 + (i === 2 ? 2.4 : 0), 0, -0.5 + (i === 2 ? 0.2 : 0)); g.add(p); });
    return g;
  }, [0, 3.6, 4.8], [0, 0.3, 0]);

  pmrem.dispose(); env.dispose(); renderer.dispose();
  cache = art;
  return art;
}
