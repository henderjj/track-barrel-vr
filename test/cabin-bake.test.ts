import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bakedMeshIn, soupOf } from '../src/scene-assets/baked-mesh.js';
import { createHull, createTurret } from '../src/scene-assets/cabin.scene-asset.js';
import {
  applyBake,
  BAKE,
  BAKE_CHANNELS,
  BAKED_MESHES,
  bakeSlot,
  bitReader,
  bitWriter,
  decodeBake,
  encodeBake,
  hashPositions,
  neighbours,
  pickFaces,
  samplePattern,
  smoothBake,
  subdivide,
  type TriangleSoup,
  VERTEX_BURIED,
  VERTEX_OUTSIDE,
  VERTEX_SEEN,
  vertexSlots,
} from '../src/sim/cabin-bake.js';
import { BAKE_SKY_AMBIENT, type CabinLook, INTERIOR_LIGHTS, insideCabin, interiorLight, turretToHull } from '../src/sim/interior.js';

/** Two triangles of a 1 m square, with a colour each. */
function square(): TriangleSoup {
  return {
    attributes: [
      { name: 'position', itemSize: 3, array: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1]) },
      { name: 'normal', itemSize: 3, array: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]) },
      { name: 'color', itemSize: 3, array: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]) },
    ],
  };
}

const area = (soup: TriangleSoup) => {
  const p = soup.attributes[0].array;
  let sum = 0;
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i];
    const uy = p[i + 4] - p[i + 1];
    const uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i];
    const vy = p[i + 7] - p[i + 1];
    const vz = p[i + 8] - p[i + 2];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
};

/**
 * The corners of `soup` that lie inside the edge (longer than `minEdge`) of
 * another triangle in the same plane: a T-junction, whose hairline crack
 * sparkles. As x, y, z. Edges are hashed into 10 cm cells, so a corner is
 * checked only against edges near it.
 */
function tJunctions(soup: TriangleSoup, minEdge = 0): number[][] {
  const p = soup.attributes.find((a) => a.name === 'position')!.array;
  const cell = 0.1;
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  // Each face's unit normal.
  const normals = new Float64Array(p.length / 3);
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i];
    const uy = p[i + 4] - p[i + 1];
    const uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i];
    const vy = p[i + 7] - p[i + 1];
    const vz = p[i + 8] - p[i + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let c = 0; c < 3; c++) normals[i / 3 + c] = n[c] / l;
  }
  for (let i = 0; i < p.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const a = i + k * 3;
      const b = i + ((k + 1) % 3) * 3;
      const length = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
      if (length <= minEdge) continue;
      const steps = Math.ceil(length / (cell / 2)) + 1;
      const seen = new Set<string>();
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const c = key(p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t);
        if (seen.has(c)) continue;
        seen.add(c);
        let list = cells.get(c);
        if (!list) cells.set(c, (list = []));
        list.push(a, b, i);
      }
    }
  }
  const found: number[][] = [];
  for (let v = 0; v < p.length; v += 3) {
    const x = p[v];
    const y = p[v + 1];
    const z = p[v + 2];
    const face = v - (v % 9);
    const list = cells.get(key(x, y, z)) ?? [];
    for (let e = 0; e < list.length; e += 3) {
      const a = list[e];
      const b = list[e + 1];
      const f = list[e + 2];
      const facing =
        normals[face / 3] * normals[f / 3] + normals[face / 3 + 1] * normals[f / 3 + 1] + normals[face / 3 + 2] * normals[f / 3 + 2];
      if (facing < 0.99) continue;
      const ex = p[b] - p[a];
      const ey = p[b + 1] - p[a + 1];
      const ez = p[b + 2] - p[a + 2];
      const l2 = ex * ex + ey * ey + ez * ez;
      const t = ((x - p[a]) * ex + (y - p[a + 1]) * ey + (z - p[a + 2]) * ez) / l2;
      if (t <= 1e-4 || t >= 1 - 1e-4) continue;
      if (Math.hypot(p[a] + ex * t - x, p[a + 1] + ey * t - y, p[a + 2] + ez * t - z) < 1e-5) {
        found.push([x, y, z]);
        break;
      }
    }
  }
  return found;
}

const freshMesh = (frame: 'hull' | 'turret') => bakedMeshIn(frame === 'hull' ? createHull() : createTurret(), frame)!;

describe('the baked cabin shading (docs/cabin-bake.md)', () => {
  it('splits faces the same way when the answers are replayed', () => {
    let n = 0;
    const writer = bitWriter();
    // Pick the first face only: it is cut down, the second left whole.
    const baked = subdivide(square(), () => {
      const answer = n++ === 0;
      writer.push(answer);
      return answer;
    });
    expect(writer.count()).toBe(2);
    const replayed = subdivide(square(), bitReader(writer.bytes(), writer.count()));
    expect(replayed.attributes.map((a) => [...a.array])).toEqual(baked.attributes.map((a) => [...a.array]));
    expect(baked.attributes[0].array.length / 9).toBeGreaterThan(2);
    // Splitting keeps the surface: the same area, each colour still its own triangles'.
    expect(area(baked)).toBeCloseTo(1, 5);
    for (const c of [baked.attributes[2].array])
      for (let i = 0; i < c.length; i += 9) expect([c[i], c[i + 3], c[i + 6]]).toSatisfy((r: number[]) => new Set(r).size === 1);
  });

  it('cuts a picked face down to short edges, without T-junctions, which sparkle as hairline cracks', () => {
    const split = subdivide(square(), () => true);
    const p = split.attributes[0].array;
    expect(area(split)).toBeCloseTo(1, 5);
    for (let i = 0; i < p.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        const a = i + k * 3;
        const b = i + ((k + 1) % 3) * 3;
        expect(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])).toBeLessThanOrEqual(BAKE.edge + 1e-6);
      }
    }
    // No corner lies inside another triangle's edge: neighbours meet corner to corner.
    for (let v = 0; v < p.length; v += 3) {
      for (let i = 0; i < p.length; i += 9) {
        for (let k = 0; k < 3; k++) {
          const a = i + k * 3;
          const b = i + ((k + 1) % 3) * 3;
          const ex = p[b] - p[a];
          const ez = p[b + 2] - p[a + 2];
          const t = ((p[v] - p[a]) * ex + (p[v + 2] - p[a + 2]) * ez) / (ex * ex + ez * ez);
          if (t <= 1e-6 || t >= 1 - 1e-6) continue;
          const off = Math.hypot(p[a] + ex * t - p[v], p[a + 2] + ez * t - p[v + 2]);
          expect(off, `corner ${p[v]}, ${p[v + 2]} on an edge`).toBeGreaterThan(1e-6);
        }
      }
    }
  });

  it("gives buried corners their seen neighbours' bake and smooths the rest, leaving the outside alone", () => {
    // A strip of five vertices: seen, buried, buried, seen, outside.
    const links = [[1], [0, 2], [1, 3], [2, 4], [3]];
    const C = BAKE_CHANNELS;
    const raw = new Uint8Array(5 * C);
    const put = (s: number, v: number) => raw.fill(v, s * C, s * C + C);
    put(0, 200);
    put(1, 0);
    put(2, 0);
    put(3, 100);
    put(4, 255);
    const state = new Uint8Array([VERTEX_SEEN, VERTEX_BURIED, VERTEX_BURIED, VERTEX_SEEN, VERTEX_OUTSIDE]);
    const out = smoothBake(raw, state, links, 5);
    const at = (s: number) => out[s * C];
    // Nothing buried stays black, and nothing goes past the seen values.
    for (const s of [0, 1, 2, 3]) {
      expect(at(s)).toBeGreaterThanOrEqual(100);
      expect(at(s)).toBeLessThanOrEqual(200);
    }
    // Smooth: no step bigger than the seen ends' difference shared over the strip.
    for (const s of [0, 1, 2]) expect(Math.abs(at(s) - at(s + 1))).toBeLessThan(60);
    expect(at(4)).toBe(255);
    expect(neighbours(new Uint32Array([0, 1, 2, 2, 1, 3]), 4).map((n) => n.sort((a, b) => a - b))).toEqual([
      [1, 2],
      [0, 2, 3],
      [0, 1, 3],
      [1, 2],
    ]);
  });

  it('reads back the file it writes', () => {
    const bits = bitWriter();
    for (const b of [true, false, true, true, false, false, false, true, true]) bits.push(b);
    const meshes = [
      {
        name: 'Hull',
        hash: 0xdeadbeef,
        bitCount: bits.count(),
        bits: bits.bytes(),
        vertexCount: 2,
        values: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      },
      { name: 'Turret', hash: 7, bitCount: 0, bits: new Uint8Array(0), vertexCount: 1, values: new Uint8Array([9, 10, 11, 12]) },
    ];
    expect(decodeBake(encodeBake(meshes))).toEqual(meshes);
    expect(decodeBake(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
  });

  it('bakes each light onto the meshes of its own frame only, three at most a frame', () => {
    for (const frame of ['hull', 'turret'] as const) {
      const slots = INTERIOR_LIGHTS.map((l) => bakeSlot(l, frame));
      const own = INTERIOR_LIGHTS.filter((l) => l.frame === frame);
      expect(own.length).toBeLessThanOrEqual(BAKE_CHANNELS - 1);
      expect(slots.filter((s) => s > 0).sort((a, b) => a - b)).toEqual(own.map((_, i) => i + 1));
      INTERIOR_LIGHTS.forEach((l, i) => expect(slots[i] > 0).toBe(l.frame === frame));
    }
    // A fixed sample pattern, inside the unit square.
    const pattern = samplePattern(BAKE.skyRays);
    expect(pattern.every((v) => v > 0 && v < 1)).toBe(true);
    expect(samplePattern(BAKE.skyRays)).toEqual(pattern);
  });

  it('darkens by the bake as the shader does', () => {
    const look: CabinLook = { driverHatch: true, gunnerHatch: true, ambient: 0.5, lamps: 1, daylight: 1 };
    const p = [0.1, 0.5, -1.2];
    const n = [0, 1, 0];
    const lit = interiorLight(p, n, 0, [0, 0, 0], look);
    const open = interiorLight(p, n, 0, [0, 0, 0], look, { sky: 1, lights: INTERIOR_LIGHTS.map(() => 1) });
    expect(open).toEqual(lit);
    const dark = interiorLight(p, n, 0, [0, 0, 0], look, { sky: 0, lights: INTERIOR_LIGHTS.map(() => 0) });
    // Nothing but the ambient left, cut to what a blocked corner keeps of it.
    expect(dark[0]).toBeGreaterThan(0);
    expect(dark[0]).toBeLessThan(lit[0] * (1 - BAKE_SKY_AMBIENT) + 1e-9 + lit[0] * 0.5);
  });

  it('splits a face whose middle is outside when it shares an edge reaching in with a split face in its plane', () => {
    // A fan of long thin faces round (0, 0), as the roof's faces fanned out from the hatch: the first's middle is inside
    // (x < 0.3), the second's (x about 0.37) is not, but their shared edge reaches in; the third, turned up out of the
    // plane, is left whole, as is the fourth, whose edge with the second lies wholly outside.
    const soup: TriangleSoup = {
      attributes: [
        {
          name: 'position',
          itemSize: 3,
          array: new Float32Array(
            [
              [0, 0, 0, 0.2, 0, -0.6, 0.6, 0, -0.6],
              [0, 0, 0, 0.6, 0, -0.6, 0.5, 0, 0],
              [0, 0, 0, 0.5, 0, 0, 0.5, 0.5, 0.2],
              [0.6, 0, -0.6, 2, 0, -0.6, 0.5, 0, 0],
            ].flat(),
          ),
        },
      ],
    };
    expect(pickFaces(soup, (x) => x < 0.3)).toEqual([true, true, false, false]);
  });

  it("leaves no T-junction inside the cabin once the shipped bake is replayed (they sparkled by the driver's hatch)", () => {
    const bakes = decodeBake(new Uint8Array(readFileSync(new URL('../public/bake/cabin.bin', import.meta.url))))!;
    const hull: [number, number, number] = [0, 0, 0];
    for (const { name, frame } of BAKED_MESHES) {
      const applied = applyBake(
        soupOf(freshMesh(frame).geometry),
        bakes.find((b) => b.name === name)!,
      )!;
      const inside = tJunctions(applied.soup, BAKE.edge + 1e-6).filter((v) =>
        insideCabin(frame === 'hull' ? v : turretToHull(v, 0, hull), 0),
      );
      expect(
        inside.map((v) => v.map((n) => n.toFixed(3)).join(' ')),
        `${name}'s T-junctions inside the cabin`,
      ).toEqual([]);
    }
  });

  it('ships a bake that fits the hull and the turret as built (else run npm run bake:cabin)', () => {
    const bakes = decodeBake(new Uint8Array(readFileSync(new URL('../public/bake/cabin.bin', import.meta.url))));
    expect(bakes, 'public/bake/cabin.bin is a bake').not.toBeNull();
    let triangles = 0;
    let before = 0;
    for (const { name, frame } of BAKED_MESHES) {
      const mesh = freshMesh(frame);
      expect(mesh, name).not.toBeNull();
      const bake = bakes!.find((b) => b.name === name);
      expect(bake, `${name} baked`).toBeDefined();
      const soup = soupOf(mesh.geometry);
      expect(
        hashPositions(soup.attributes.find((a) => a.name === 'position')!.array),
        `${name} unchanged since the bake: run npm run bake:cabin`,
      ).toBe(bake!.hash);
      const applied = applyBake(soup, bake!);
      expect(applied, `${name}'s bake applies`).not.toBeNull();
      expect(vertexSlots(applied!.soup).count).toBe(bake!.vertexCount);
      before += soup.attributes[0].array.length / 9;
      triangles += applied!.soup.attributes[0].array.length / 9;
    }
    // The split faces' cost (docs/cabin-bake.md): about 15k triangles became about 56k.
    expect(before).toBeGreaterThan(10000);
    expect(triangles).toBeLessThan(60000);
  });
});
