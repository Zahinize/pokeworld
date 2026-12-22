/**
 * The friends' speedboat (the arrival scene, 2026-12-21): an original runabout lofted from six hull sections —
 * a white V-hull with a coral sheer stripe, a cream foredeck, a teak cockpit with a helm console and a windscreen,
 * a stern bench and an outboard. Flat-shaded like the reef's rocks, with an ink hull like the trainers.
 * Boat-local: the bow points down −z, +y is up from the waterline, +x is starboard.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LADDER } from '@/engine/cinematic/arrival';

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
  // ---- the helm (USER FEEDBACK 2026-12-23: a proper steering station, not a bare ring): a console with a raked
  // instrument panel — three dials, a chart screen, a row of switches — a compass, a throttle with a red knob, a
  // framed windscreen, and a spoked wheel on its column, facing the one who steers
  const HX = 0.42, steel = '#c9d1dc', wood = '#8a5a34';
  put(new THREE.BoxGeometry(0.95, 0.62, 0.5), colors.hull, [HX, DECK_Y + 0.31, -1.05]);                       // console
  put(new THREE.BoxGeometry(0.99, 0.03, 0.54), colors.trim, [HX, DECK_Y + 0.635, -1.05]);                      // its top, with a lip
  put(new THREE.BoxGeometry(0.7, 0.3, 0.012), '#d9dee6', [HX, DECK_Y + 0.3, -0.795]);                          // a locker door in its aft face
  put(new THREE.BoxGeometry(0.06, 0.02, 0.02), steel, [HX, DECK_Y + 0.42, -0.785]);                            // and its pull
  { // the instrument panel: a dark fascia raked back toward the helm; everything on it sits in its plane
    const rake = -0.5, cy = DECK_Y + 0.75, cz = -1.0;
    const uy = Math.cos(rake), uz = Math.sin(rake), ny = -Math.sin(rake), nz = Math.cos(rake);              // panel-up and panel-normal in the boat's y/z
    const at = (ox: number, oy: number, lift: number): [number, number, number] => [HX + ox, cy + oy * uy + lift * ny, cz + oy * uz + lift * nz];
    put(new THREE.BoxGeometry(0.8, 0.22, 0.03), colors.trim, at(0, 0, 0), [rake, 0, 0]);
    put(new THREE.BoxGeometry(0.84, 0.025, 0.05), '#161b24', at(0, 0.115, 0.012), [rake, 0, 0]);                  // a brow over it, against the glare
    for (const [ox, r] of [[-0.29, 0.05], [-0.17, 0.05], [0.3, 0.042]] as const) {                               // speed, revs, fuel
      put(new THREE.CylinderGeometry(r + 0.008, r + 0.008, 0.012, 20), steel, at(ox, 0.012, 0.018), [rake + Math.PI / 2, 0, 0]);
      put(new THREE.CylinderGeometry(r, r, 0.014, 20), '#f7f2e4', at(ox, 0.012, 0.021), [rake + Math.PI / 2, 0, 0]);
      { const n = new THREE.BoxGeometry(0.006, r * 0.82, 0.004); n.translate(0, r * 0.36, 0); put(n, '#d8352a', at(ox, 0.012, 0.03), [rake, 0, 0.7 - ox * 2.2]); }   // the needle
      put(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 8), '#161b24', at(ox, 0.012, 0.028), [rake + Math.PI / 2, 0, 0]);
    }
    put(new THREE.BoxGeometry(0.25, 0.16, 0.012), '#161b24', at(0.065, 0.008, 0.018), [rake, 0, 0]);             // the chart screen's bezel
    put(new THREE.BoxGeometry(0.22, 0.13, 0.012), '#3fd3c4', at(0.065, 0.008, 0.021), [rake, 0, 0]);             // the screen: the sea
    put(new THREE.BoxGeometry(0.07, 0.05, 0.012), '#9ee8a0', at(0.11, 0.03, 0.024), [rake, 0, 0.3]);             // an island on it
    put(new THREE.BoxGeometry(0.012, 0.012, 0.014), '#ee5a3c', at(0.03, -0.02, 0.026), [rake, 0, 0.78]);         // and the boat
    for (const [k, c2] of ['#ee5a3c', '#f2c14e', '#3fd3c4', '#f7f2e4'].entries()) put(new THREE.BoxGeometry(0.022, 0.03, 0.016), c2, at(-0.3 + k * 0.045, -0.078, 0.02), [rake - 0.25, 0, 0]);   // switches
  }
  put(new THREE.CylinderGeometry(0.06, 0.068, 0.03, 16), colors.trim, [HX - 0.3, DECK_Y + 0.665, -1.16]);       // the compass: a base
  put(new THREE.SphereGeometry(0.055, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#f7f2e4', [HX - 0.3, DECK_Y + 0.68, -1.16]);   // and its dome
  put(new THREE.BoxGeometry(0.012, 0.05, 0.012), '#d8352a', [HX - 0.3, DECK_Y + 0.7, -1.16]);
  // the throttle: a housing on the console's starboard shoulder, a chrome lever pushed a little ahead, a red knob
  put(new THREE.BoxGeometry(0.1, 0.07, 0.17), colors.trim, [HX + 0.38, DECK_Y + 0.68, -0.98]);
  put(new THREE.CylinderGeometry(0.011, 0.011, 0.2, 8), steel, [HX + 0.38, DECK_Y + 0.8, -1.02], [-0.42, 0, 0]);
  put(new THREE.SphereGeometry(0.03, 12, 10), '#d8352a', [HX + 0.38, DECK_Y + 0.89, -1.06]);
  { // the wheel: a wooden rim on three steel spokes, a hub with a cap, a column down into the console
    const tilt = -0.9, R = 0.18, wy = DECK_Y + 0.72, wz = -0.76;
    const ay = -Math.sin(tilt), az = Math.cos(tilt);                                                             // its axis points up and aft, at the helm
    put(new THREE.TorusGeometry(R, 0.021, 8, 28), wood, [HX, wy, wz], [tilt, 0, 0]);
    put(new THREE.TorusGeometry(R - 0.03, 0.006, 5, 28), steel, [HX, wy, wz], [tilt, 0, 0]);                      // a thin inner ring
    for (let k = 0; k < 3; k++) { const sp = new THREE.BoxGeometry(R - 0.03, 0.026, 0.012); sp.translate((R - 0.03) / 2 + 0.02, 0, 0); put(sp, steel, [HX, wy, wz], [tilt, 0, Math.PI / 2 + k * (Math.PI * 2 / 3)]); }
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, kn = new THREE.SphereGeometry(0.016, 8, 6); kn.translate(Math.cos(a) * (R + 0.03), Math.sin(a) * (R + 0.03), 0); put(kn, wood, [HX, wy, wz], [tilt, 0, 0]); }   // the grips round the rim
    put(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 16), steel, [HX, wy, wz], [tilt + Math.PI / 2, 0, 0]);    // hub
    put(new THREE.CylinderGeometry(0.026, 0.026, 0.014, 14), colors.stripe, [HX, wy + ay * 0.03, wz + az * 0.03], [tilt + Math.PI / 2, 0, 0]);   // its cap
    put(new THREE.CylinderGeometry(0.022, 0.03, 0.2, 10), colors.trim, [HX, wy - ay * 0.11, wz - az * 0.11], [tilt + Math.PI / 2, 0, 0]);       // column
  }
  // a leaning post behind the helm instead of a seat: the one who steers stands between it and the wheel
  put(new THREE.BoxGeometry(0.52, 0.12, 0.16), colors.seat, [HX, DECK_Y + 0.74, -0.2]);
  for (const sx of [-0.2, 0.2]) put(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 8), steel, [HX + sx, DECK_Y + 0.35, -0.2]);
  // the windscreen's frame: a top bar and two posts, raked with the glass
  put(new THREE.BoxGeometry(1.04, 0.024, 0.024), colors.trim, [HX, DECK_Y + 0.86 + 0.21 * Math.cos(-0.5), -1.2 + 0.21 * Math.sin(-0.5)]);
  for (const sx of [-0.51, 0.51]) put(new THREE.BoxGeometry(0.024, 0.44, 0.024), colors.trim, [HX + sx, DECK_Y + 0.86, -1.2], [-0.5, 0, 0]);

  // ---- the boarding ladder on the starboard quarter (USER FEEDBACK 2026-12-23): two steel rails hooked over the
  // gunwale with a handhold above it, and teak treads from just under the rail down into the water
  for (const sz of [-1, 1]) {
    const z = LADDER.z + sz * LADDER.half;
    const rail = new THREE.CatmullRomCurve3([
      new THREE.Vector3(LADDER.x, LADDER.bottom - 0.08, z), new THREE.Vector3(LADDER.x, 0.2, z), new THREE.Vector3(LADDER.x, 0.86, z),
      new THREE.Vector3(LADDER.x - 0.06, 1.14, z), new THREE.Vector3(LADDER.x - 0.2, 1.2, z), new THREE.Vector3(LADDER.x - 0.31, 1.06, z), new THREE.Vector3(LADDER.x - 0.33, 0.8, z),
    ]);
    put(new THREE.TubeGeometry(rail, 28, 0.019, 6), steel, [0, 0, 0]);
    put(new THREE.SphereGeometry(0.026, 8, 6), steel, [LADDER.x, LADDER.bottom - 0.08, z]);                       // a cap on its foot
    put(new THREE.BoxGeometry(0.05, 0.03, 0.05), colors.trim, [LADDER.x - 0.33, 0.8, z]);                         // its foot on the inside
  }
  for (let k = 0; k < LADDER.treads; k++) {
    const y = LADDER.top + (LADDER.bottom - LADDER.top) * (k / (LADDER.treads - 1));
    put(new THREE.BoxGeometry(LADDER.depth, 0.026, LADDER.half * 2), colors.teak, [LADDER.x + LADDER.depth / 2 - 0.01, y, LADDER.z]);
    put(new THREE.BoxGeometry(0.012, 0.03, LADDER.half * 2), '#a8733f', [LADDER.x + LADDER.depth - 0.012, y, LADDER.z]);   // a darker nosing
  }
  for (const y of [0.5, -0.2]) put(new THREE.BoxGeometry(0.07, 0.03, LADDER.half * 2 + 0.04), steel, [LADDER.x - 0.035, y, LADDER.z]);   // stand-offs against the hull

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
