/**
 * The house rules from AGENTS.md that a linter can check, as an oxlint JS
 * plugin (ESLint's rule API). `.oxlintrc.json` turns them on; the tests are
 * in test/lint-rules.test.ts. See docs/testing.md#lint-and-format.
 */

/** Is `node` the class body of a system (`class X extends createSystem(...)`)? */
function isSystemClass(node) {
  const sup = node?.superClass;
  return sup?.type === 'CallExpression' && sup.callee.type === 'Identifier' && sup.callee.name === 'createSystem';
}

/** The `update()` method of a system class that `node` sits in, if any, without crossing into another class. */
function systemUpdateOf(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type === 'MethodDefinition') {
      return n.key.type === 'Identifier' && n.key.name === 'update' && !n.static && isSystemClass(n.parent?.parent) ? n : null;
    }
    if (n.type === 'ClassBody' || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return null;
  }
  return null;
}

const noUpdateAllocation = {
  meta: {
    type: 'problem',
    docs: {
      description: "Allocate in a system's init() or as class properties, never in update(), which runs every frame.",
    },
    messages: {
      alloc:
        "{{what}} in a system's update() allocates every frame: make it a class property, set up in init(), and reuse it (AGENTS.md conventions). If it runs only on a rare event, say so in an oxlint-disable-next-line comment.",
    },
    schema: [],
  },
  create(context) {
    const report = (node, what) => {
      if (systemUpdateOf(node)) context.report({ node, messageId: 'alloc', data: { what } });
    };
    return {
      NewExpression(node) {
        const name = node.callee.type === 'Identifier' ? node.callee.name : 'an object';
        // Throwing is not the hot path.
        if (node.parent?.type === 'ThrowStatement') return;
        report(node, `new ${name}()`);
      },
      ArrayExpression(node) {
        report(node, 'An array literal');
      },
      ObjectExpression(node) {
        report(node, 'An object literal');
      },
      ArrowFunctionExpression(node) {
        report(node, 'A closure');
      },
      FunctionExpression(node) {
        if (node.parent?.type !== 'MethodDefinition') report(node, 'A closure');
      },
    };
  },
};

/** The name an expression ends in: `entity` for `entity`, `this.entity` or `a.b.entity`. */
function lastName(node) {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') return node.property.name;
  return null;
}

/** A rule that reports one message on each node `match` picks out. */
function simpleRule(description, message, visitors) {
  return {
    meta: { type: 'problem', docs: { description }, messages: { bad: message }, schema: [] },
    create(context) {
      const out = {};
      for (const [type, match] of Object.entries(visitors)) {
        out[type] = (node) => {
          if (match(node)) context.report({ node, messageId: 'bad' });
        };
      }
      return out;
    },
  };
}

const noEntityDestroy = simpleRule(
  'Free an entity with dispose(), not destroy().',
  'entity.destroy() leaks GPU memory: use entity.dispose() (AGENTS.md).',
  {
    CallExpression: (node) => {
      const callee = node.callee;
      if (callee.type !== 'MemberExpression' || callee.computed || callee.property.name !== 'destroy') return false;
      return /entity$/i.test(lastName(callee.object) ?? '');
    },
  },
);

const noSceneAdd = simpleRule(
  "Make entities with world.createTransformEntity(), never scene.add().",
  "Adding to the scene directly bypasses the ECS: use world.createTransformEntity(object) (AGENTS.md).",
  {
    CallExpression: (node) => {
      const callee = node.callee;
      return (
        callee.type === 'MemberExpression' &&
        !callee.computed &&
        callee.property.name === 'add' &&
        lastName(callee.object) === 'scene'
      );
    },
  },
);

const noRawRaycaster = simpleRule(
  'Use the RayInteractable component, never a manual Raycaster.',
  'Give the object the RayInteractable component instead of casting rays by hand (AGENTS.md).',
  { NewExpression: (node) => lastName(node.callee) === 'Raycaster' },
);

const noRawGltfLoader = simpleRule(
  'Load assets through AssetManager and the manifest, never a raw GLTFLoader.',
  'Load models through AssetManager and the asset manifest (src/assets.ts), not a GLTFLoader of your own (AGENTS.md).',
  { NewExpression: (node) => lastName(node.callee) === 'GLTFLoader' },
);

export default {
  meta: { name: 'house' },
  rules: {
    'no-update-allocation': noUpdateAllocation,
    'no-entity-destroy': noEntityDestroy,
    'no-scene-add': noSceneAdd,
    'no-raw-raycaster': noRawRaycaster,
    'no-raw-gltf-loader': noRawGltfLoader,
  },
};
