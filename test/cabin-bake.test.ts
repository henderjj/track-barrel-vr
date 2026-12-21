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
  samplePattern,
  subdivide,
  type TriangleSoup,
  vertexSlots,
} from '../src/sim/cabin-bake.js';
import { BAKE_SKY_AMBIENT, type CabinLook, INTERIOR_LIGHTS, interiorLight } from '../src/sim/interior.js';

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

const freshMesh = (frame: 'hull' | 'turret') => bakedMeshIn(frame === 'hull' ? createHull() : createTurret(), frame)!;

describe('the baked cabin shading (docs/cabin-bake.md)', () => {
  it('splits faces the same way when the answers are replayed', () => {
    let n = 0;
    const writer = bitWriter();
    // Some answers: split the first few, then every third.
    const baked = subdivide(square(), () => {
      const answer = n++ < 6 || n % 3 === 0;
      writer.push(answer);
      return answer;
    });
    const replayed = subdivide(square(), bitReader(writer.bytes(), writer.count()));
    expect(replayed.attributes.map((a) => [...a.array])).toEqual(baked.attributes.map((a) => [...a.array]));
    expect(baked.attributes[0].array.length / 9).toBeGreaterThan(2);
    // Splitting keeps the surface: the same area, each colour still its own triangles'.
    expect(area(baked)).toBeCloseTo(1, 5);
    for (const c of [baked.attributes[2].array])
      for (let i = 0; i < c.length; i += 9) expect([c[i], c[i + 3], c[i + 6]]).toSatisfy((r: number[]) => new Set(r).size === 1);
  });

  it('never splits an edge shorter than the shortest it allows', () => {
    const shortest: number[] = [];
    subdivide(square(), (c) => {
      const e = [0, 1, 2].map((k) =>
        Math.hypot(c[k * 3] - c[((k + 1) % 3) * 3], c[k * 3 + 1] - c[((k + 1) % 3) * 3 + 1], c[k * 3 + 2] - c[((k + 1) % 3) * 3 + 2]),
      );
      shortest.push(Math.max(...e));
      return true;
    });
    expect(Math.min(...shortest)).toBeGreaterThan(BAKE.minEdge);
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
    // The split faces' cost (docs/cabin-bake.md): about 15k triangles became about 50k.
    expect(before).toBeGreaterThan(10000);
    expect(triangles).toBeLessThan(60000);
  });
});
