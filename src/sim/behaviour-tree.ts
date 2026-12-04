/**
 * A small behaviour tree runtime (F5.20, docs/tank-ai.md; the plan is
 * docs/ctf-plan.md): the AI tanks' trees are built from it
 * (src/sim/tank-ai.ts).
 *
 * A tree is asked from its root, a few times a second. Each node answers
 * SUCCESS, FAILURE or RUNNING:
 *
 * - a **selector** asks its children in order and answers with the first
 *   that doesn't fail (a list of choices, the first that applies wins);
 * - a **sequence** asks its children in order while they succeed, and
 *   answers with the first that doesn't (a list of steps, all must hold);
 * - a **condition** answers SUCCESS or FAILURE from a check;
 * - an **action** does something and answers how it went. An action that
 *   doesn't fail names the branch the tree took (`context.branch`), so the
 *   tests and the hook can say what a tank is doing.
 *
 * The tree is built once and is stateless: everything it reads and writes
 * is on the context, so one tree serves every tank and a tick allocates
 * nothing. Engine-free.
 */

export const SUCCESS = 0;
export const FAILURE = 1;
export const RUNNING = 2;
export type Status = typeof SUCCESS | typeof FAILURE | typeof RUNNING;

/** What every tree's context carries: the name of the last action that ran. */
export interface TreeContext {
  branch: string;
}

/** A node of a tree over context `C`. */
export interface TreeNode<C extends TreeContext> {
  readonly name: string;
  tick(c: C): Status;
}

/** The first child that doesn't fail answers; FAILURE if all do. */
export function selector<C extends TreeContext>(name: string, ...children: TreeNode<C>[]): TreeNode<C> {
  return {
    name,
    tick(c) {
      for (const child of children) {
        const s = child.tick(c);
        if (s !== FAILURE) return s;
      }
      return FAILURE;
    },
  };
}

/** Each child in turn while they succeed; the first that doesn't answers. SUCCESS if all do. */
export function sequence<C extends TreeContext>(name: string, ...children: TreeNode<C>[]): TreeNode<C> {
  return {
    name,
    tick(c) {
      for (const child of children) {
        const s = child.tick(c);
        if (s !== SUCCESS) return s;
      }
      return SUCCESS;
    },
  };
}

/** SUCCESS if `check` holds, else FAILURE. */
export function condition<C extends TreeContext>(name: string, check: (c: C) => boolean): TreeNode<C> {
  return {
    name,
    tick: (c) => (check(c) ? SUCCESS : FAILURE),
  };
}

/** Does `run`; unless it fails, the tree took this branch (`c.branch`). */
export function action<C extends TreeContext>(name: string, run: (c: C) => Status): TreeNode<C> {
  return {
    name,
    tick(c) {
      const s = run(c);
      if (s !== FAILURE) c.branch = name;
      return s;
    },
  };
}

/** `check`, then `then`: the usual shape of a branch ("if this, do that"). */
export function when<C extends TreeContext>(name: string, check: (c: C) => boolean, then: TreeNode<C>): TreeNode<C> {
  return sequence(name, condition(name, check), then);
}
