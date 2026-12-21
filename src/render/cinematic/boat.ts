/**
 * The friends' speedboat (the arrival scene, 2026-12-21): an original runabout lofted from six hull sections —
 * a white V-hull with a coral sheer stripe, a cream foredeck, a teak cockpit with a helm console and a windscreen,
 * a stern bench and an outboard. Flat-shaded like the reef's rocks, with an ink hull like the trainers.
 * Boat-local: the bow points down −z, +y is up from the waterline, +x is starboard.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Hull sections bow → stern: z, half-beam, keel height, gunwale height. */
const SECTIONS: [number, number, number, number][] = [
  [-3.35, 0.03, 0.62, 0.98], [-2.6, 0.56, 0.06, 0.94], [-1.5, 0.98, -0.22, 0.88], [0, 1.1, -0.3, 0.82], [1.8, 1.08, -0.3, 0.78], [3.0, 1.0, -0.28, 0.76],
];
const DECK_Y = 0.42, COCKPIT_FROM = 2;   // the cockpit opens at SECTIONS[2]

export interface Boat { root: THREE.Group; dispose(): void }

export function buildBoat(colors = { hull: '#f6f8fb', stripe: '#ee5a3c', deck: '#f1e6cf', teak: '#c98f5a', trim: '#2b3340', seat: '#19b5a5' }): Boat {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  const tri = (a: number[], b: number[], d: number[], color: string) => { c.set(color); pos.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b); };
  const quad = (a: number[], b: number[], d: number[], e: number[], color: string) => { tri(a, b, d, color); tri(a, d, e, color); };
  /** A section's points on one side (s = ±1): keel, chine, the stripe's lower edge, gunwale. */
  const pts = (i: number, s: number) => {
    const [z, b, k, g] = SECTIONS[i];
    const chineY = k + (g - k) * 0.34;
    return { keel: [0, k, z], chine: [s * b * 0.84, chineY, z], mid: [s * b * 0.97, g - (g - chineY) * 0.32, z], gun: [s * b, g, z] };
  };
  for (let i = 0; i < SECTIONS.length - 1; i++) for (const s of [1, -1]) {
    const a = pts(i, s), b = pts(i + 1, s);
    // winding flips with the side so every face looks outward
    const q = (p1: number[], p2: number[], p3: number[], p4: number[], color: string) => (s > 0 ? quad(p1, p2, p3, p4, color) : quad(p4, p3, p2, p1, color));
    q(a.keel, b.keel, b.chine, a.chine, '#dfe5ee');        // bottom
    q(a.chine, b.chine, b.mid, a.mid, colors.hull);        // topsides
    q(a.mid, b.mid, b.gun, a.gun, colors.stripe);          // sheer stripe
  }
  { // transom
    const r = pts(SECTIONS.length - 1, 1), l = pts(SECTIONS.length - 1, -1);
    quad(l.keel, l.chine, r.chine, r.keel, colors.hull); quad(l.chine, l.mid, r.mid, r.chine, colors.hull); quad(l.mid, l.gun, r.gun, r.mid, colors.stripe);
  }
  // foredeck, closed over the bow
  for (let i = 0; i < COCKPIT_FROM; i++) { const a0 = pts(i, -1), a1 = pts(i, 1), b0 = pts(i + 1, -1), b1 = pts(i + 1, 1); quad(a0.gun, b0.gun, b1.gun, a1.gun, colors.deck); }
  // the cockpit: a teak sole, inner walls, and a bulkhead under the foredeck
  for (let i = COCKPIT_FROM; i < SECTIONS.length - 1; i++) {
    const [z0, b0] = SECTIONS[i], [z1, b1] = SECTIONS[i + 1], g0 = SECTIONS[i][3], g1 = SECTIONS[i + 1][3], w = 0.9;
    quad([-b0 * w, DECK_Y, z0], [-b1 * w, DECK_Y, z1], [b1 * w, DECK_Y, z1], [b0 * w, DECK_Y, z0], colors.teak);
    for (const s of [1, -1]) {
      const p1 = [s * b0 * w, DECK_Y, z0], p2 = [s * b1 * w, DECK_Y, z1], p3 = [s * b1, g1, z1], p4 = [s * b0, g0, z0];
      if (s > 0) quad(p1, p2, p3, p4, '#e9edf3'); else quad(p4, p3, p2, p1, '#e9edf3');
    }
  }
  { const [z, b, , g] = SECTIONS[COCKPIT_FROM]; quad([-b, g, z], [-b * 0.9, DECK_Y, z], [b * 0.9, DECK_Y, z], [b, g, z], '#e9edf3'); }
  { const [z, b, , g] = SECTIONS[SECTIONS.length - 1]; quad([b, g, z], [b * 0.9, DECK_Y, z], [-b * 0.9, DECK_Y, z], [-b, g, z], '#e9edf3'); }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hull.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  hull.computeVertexNormals();

  // fittings, each a simple painted solid
  const parts: THREE.BufferGeometry[] = [hull];
  const put = (g: THREE.BufferGeometry, color: string, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) => {
    let x = g.index ? g.toNonIndexed() : g; if (x !== g) g.dispose();
    x.deleteAttribute('uv');
    x.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
    x.computeVertexNormals();
    c.set(color); const n = x.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    x.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(x);
  };
  put(new THREE.BoxGeometry(0.95, 0.62, 0.5), colors.hull, [0.42, DECK_Y + 0.31, -1.05]);                      // helm console
  put(new THREE.BoxGeometry(0.9, 0.05, 0.36), colors.trim, [0.42, DECK_Y + 0.64, -1.0], [0.25, 0, 0]);         // dash
  put(new THREE.TorusGeometry(0.14, 0.022, 6, 16), colors.trim, [0.42, DECK_Y + 0.72, -0.78], [-0.9, 0, 0]);   // wheel
  put(new THREE.BoxGeometry(0.5, 0.1, 0.42), colors.seat, [0.42, DECK_Y + 0.42, -0.42]);                        // helm seat
  put(new THREE.BoxGeometry(0.1, 0.42, 0.1), colors.trim, [0.42, DECK_Y + 0.2, -0.42]);
  put(new THREE.BoxGeometry(1.75, 0.36, 0.46), colors.hull, [0, DECK_Y + 0.18, 2.72]);                          // stern bench
  put(new THREE.BoxGeometry(1.7, 0.09, 0.44), colors.seat, [0, DECK_Y + 0.4, 2.72]);
  put(new THREE.BoxGeometry(0.34, 0.5, 0.42), colors.trim, [0, 0.74, 3.28]);                                    // outboard
  put(new THREE.BoxGeometry(0.38, 0.2, 0.5), '#e9edf3', [0, 1.06, 3.26]);
  put(new THREE.BoxGeometry(0.12, 0.7, 0.14), colors.trim, [0, 0.2, 3.34]);
  put(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6), '#c9d1dc', [-0.5, 1.4, -1.25]);                         // a whip aerial
  put(new THREE.BoxGeometry(0.22, 0.14, 0.01), colors.seat, [-0.39, 1.82, -1.25]);                              // and its pennant
  // bow rail: a low hoop round the foredeck
  const rail = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.92, 1.12, -1.6), new THREE.Vector3(-0.55, 1.2, -2.55), new THREE.Vector3(0, 1.26, -3.2), new THREE.Vector3(0.55, 1.2, -2.55), new THREE.Vector3(0.92, 1.12, -1.6)]);
  put(new THREE.TubeGeometry(rail, 20, 0.018, 5), '#c9d1dc', [0, 0, 0]);
  for (const [x, z] of [[-0.9, -1.62], [0.9, -1.62], [-0.55, -2.55], [0.55, -2.55]]) put(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 5), '#c9d1dc', [x, 1.04, z]);

  const geo = mergeGeometries(parts, false)!; parts.forEach((g) => g.dispose());
  const ramp = new THREE.DataTexture(new Uint8Array([140, 210, 255]), 3, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp, side: THREE.DoubleSide });
  const ink = new THREE.MeshBasicMaterial({ color: '#2a2030', side: THREE.BackSide });
  ink.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * 0.018;'); };
  ink.customProgramCacheKey = () => 'pw-boat-ink';
  // the windscreen: a raked pane of glass over the console
  const glassGeo = new THREE.PlaneGeometry(1.0, 0.42); glassGeo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0.42, DECK_Y + 0.86, -1.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0)), new THREE.Vector3(1, 1, 1)));
  const glass = new THREE.MeshBasicMaterial({ color: '#bfeaff', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
  const root = new THREE.Group(); root.name = 'arrival-boat';
  root.add(new THREE.Mesh(geo, toon), new THREE.Mesh(geo, ink), new THREE.Mesh(glassGeo, glass));
  return { root, dispose() { geo.dispose(); glassGeo.dispose(); ramp.dispose(); toon.dispose(); ink.dispose(); glass.dispose(); } };
}
