import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The house rules in .oxlintrc.json (scripts/lint/house-rules.mjs and the
 * restricted imports) run over small files that break them, and over ones
 * that don't. The rules are taken from the real config, so this checks what
 * `npm run lint` checks.
 */

const root = join(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(join(root, '.oxlintrc.json'), 'utf8')) as { rules: Record<string, unknown> };
const houseRules = Object.fromEntries(
  Object.entries(config.rules).filter(([name]) => name.startsWith('house/') || name === 'no-restricted-imports'),
);

let dir = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'house-lint-'));
  writeFileSync(
    join(dir, 'oxlintrc.json'),
    JSON.stringify({
      jsPlugins: [join(root, 'scripts/lint/house-rules.mjs')],
      categories: { correctness: 'off' },
      rules: houseRules,
    }),
  );
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** The rules each line of `code` breaks, as `line:rule`. */
function lint(code: string): string[] {
  const file = join(dir, `case-${Math.random().toString(36).slice(2)}.ts`);
  writeFileSync(file, code);
  let out: string;
  try {
    out = execFileSync(join(root, 'node_modules/.bin/oxlint'), ['-c', join(dir, 'oxlintrc.json'), '-f', 'json', file], {
      encoding: 'utf8',
    });
  } catch (error) {
    // oxlint exits 1 when it finds something.
    out = (error as { stdout: string }).stdout;
  }
  const report = JSON.parse(out) as { diagnostics: { code: string; labels: { span: { line: number } }[] }[] };
  return report.diagnostics.map((d) => `${d.labels[0]?.span.line}:${d.code}`).sort();
}

describe('house lint rules', () => {
  it("flags allocations in a system's update(), not in init() or outside systems", () => {
    const code = [
      "import { createSystem, Vector3 } from '@iwsdk/core';",
      'export class S extends createSystem({}) {',
      '  private v = new Vector3();',
      '  init(): void { const a = [1]; const o = { a }; void o; }',
      '  update(): void {',
      '    const v = new Vector3();',
      '    const list = [v];',
      '    const o = { list };',
      '    list.forEach((x) => x.setScalar(0));',
      "    if (!o) throw new Error('never');",
      '    this.v.set(1, 2, 3);',
      '  }',
      '}',
      'class Plain { update(): void { const a = [1]; void a; } }',
      'void Plain;',
    ].join('\n');
    expect(lint(code)).toEqual([
      '6:house(no-update-allocation)',
      '7:house(no-update-allocation)',
      '8:house(no-update-allocation)',
      '9:house(no-update-allocation)',
    ]);
  });

  it('allows an allocation that says why on the line before', () => {
    const code = [
      "import { createSystem } from '@iwsdk/core';",
      'export class S extends createSystem({}) {',
      '  update(): void {',
      '    // oxlint-disable-next-line house/no-update-allocation -- only on a rare event',
      '    console.log({ rare: true });',
      '  }',
      '}',
    ].join('\n');
    expect(lint(code)).toEqual([]);
  });

  it('flags three imported directly, but not a type from three/addons', () => {
    const code = [
      "import { Vector3 } from 'three';",
      "import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';",
      "import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';",
      "import { Vector2 } from '@iwsdk/core';",
      'export const used = [Vector3, GLTFLoader, Vector2] as unknown as GLTF;',
    ].join('\n');
    expect(lint(code)).toEqual(['1:eslint(no-restricted-imports)', '2:eslint(no-restricted-imports)']);
  });

  it('flags entity.destroy(), scene.add(), a Raycaster and a GLTFLoader of our own', () => {
    const code = [
      'declare const entity: { destroy(): void; dispose(): void };',
      'declare const world: { scene: { add(o: unknown): void } };',
      'declare const Raycaster: new () => unknown;',
      'declare const GLTFLoader: new () => unknown;',
      'declare const panel: { destroy(): void };',
      'entity.destroy();',
      'entity.dispose();',
      'world.scene.add({});',
      'new Raycaster();',
      'new GLTFLoader();',
      'panel.destroy();',
    ].join('\n');
    expect(lint(code)).toEqual([
      '10:house(no-raw-gltf-loader)',
      '6:house(no-entity-destroy)',
      '8:house(no-scene-add)',
      '9:house(no-raw-raycaster)',
    ]);
  });
});
