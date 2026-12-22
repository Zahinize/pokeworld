/** Uniform grid spatial hash for fast neighbour queries in 3D (cell size ≈ typical interaction radius). */
export class SpatialHash<T extends { x: number; y: number; z: number }> {
  private cells = new Map<number, T[]>();
  /** The buckets filled since the last clear. A bucket is emptied, not thrown away (performance pass, 2026-12-24):
   *  the grid is rebuilt every tick, and a fresh array per occupied cell per tick was most of the engine's garbage.
   *  Items sit in a bucket in the order they were inserted, exactly as before, so every query visits them the same. */
  private used: T[][] = [];
  /** The box of cells holding anything this tick. A query looks only where the box and its own range overlap: the
   *  cells it skips are empty, so it meets the same items in the same order with far fewer look-ups (a 45 m query
   *  spans ten cells of height; the reef occupies four or five). */
  private x0 = Infinity; private x1 = -Infinity; private y0 = Infinity; private y1 = -Infinity; private z0 = Infinity; private z1 = -Infinity;
  constructor(private cellSize = 12) {}

  private key(cx: number, cy: number, cz: number): number {
    return ((cx & 0x3ff) << 20) | ((cy & 0x3ff) << 10) | (cz & 0x3ff);
  }

  clear() { const u = this.used; for (let i = 0; i < u.length; i++) u[i].length = 0; u.length = 0; this.x0 = this.y0 = this.z0 = Infinity; this.x1 = this.y1 = this.z1 = -Infinity; }

  insert(item: T) {
    const cs = this.cellSize;
    const cx = Math.floor(item.x / cs), cy = Math.floor(item.y / cs), cz = Math.floor(item.z / cs);
    const k = this.key(cx + 512, cy + 512, cz + 512);
    if (cx < this.x0) this.x0 = cx; if (cx > this.x1) this.x1 = cx;
    if (cy < this.y0) this.y0 = cy; if (cy > this.y1) this.y1 = cy;
    if (cz < this.z0) this.z0 = cz; if (cz > this.z1) this.z1 = cz;
    let arr = this.cells.get(k);
    if (!arr) { arr = []; this.cells.set(k, arr); }
    if (arr.length === 0) this.used.push(arr);
    arr.push(item);
  }

  /** Calls fn for each item within radius (approximate by cells, exact by distance check). */
  query(x: number, y: number, z: number, radius: number, fn: (item: T, d2: number) => void) {
    const cs = this.cellSize;
    const r2 = radius * radius;
    const x0 = Math.max(Math.floor((x - radius) / cs), this.x0), x1 = Math.min(Math.floor((x + radius) / cs), this.x1);
    const y0 = Math.max(Math.floor((y - radius) / cs), this.y0), y1 = Math.min(Math.floor((y + radius) / cs), this.y1);
    const z0 = Math.max(Math.floor((z - radius) / cs), this.z0), z1 = Math.min(Math.floor((z + radius) / cs), this.z1);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++)
        for (let cz = z0; cz <= z1; cz++) {
          const arr = this.cells.get(this.key(cx + 512, cy + 512, cz + 512));
          if (!arr || arr.length === 0) continue;
          for (let i = 0; i < arr.length; i++) {
            const it = arr[i];
            const dx = it.x - x, dy = it.y - y, dz = it.z - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 <= r2) fn(it, d2);
          }
        }
  }
}
