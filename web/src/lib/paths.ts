/**
 * Dotted-path helpers for policy configs. Server paths address list items either by index
 * ("benefits.3.annualLimitSen") or by id ("benefits.optical.annualLimitSen"); both resolve
 * to the same index-based path here, which is also the id of the editor input.
 */
type Obj = Record<string, unknown>;

export function resolvePath(config: unknown, path: string): (string | number)[] | null {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  const out: (string | number)[] = [];
  let node: unknown = config;
  for (const part of parts) {
    if (Array.isArray(node)) {
      const idx = /^\d+$/.test(part) ? Number(part) : node.findIndex((x) => (x as Obj | null)?.id === part);
      if (idx < 0 || idx >= node.length) return null;
      out.push(idx);
      node = node[idx];
    } else {
      out.push(part);
      node = node && typeof node === "object" ? (node as Obj)[part] : undefined;
    }
  }
  return out;
}

export function getAt(obj: unknown, path: (string | number)[]): unknown {
  let node = obj;
  for (const p of path) {
    if (node == null || typeof node !== "object") return undefined;
    node = (node as Obj)[p as string];
  }
  return node;
}

/** Immutable set; creates missing objects along the way. */
export function setAt<T>(obj: T, path: (string | number)[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  const base: unknown = obj ?? (typeof head === "number" ? [] : {});
  if (Array.isArray(base)) {
    const copy = [...base];
    copy[head as number] = setAt(copy[head as number], rest, value);
    return copy as T;
  }
  const o = base as Obj;
  return { ...o, [head]: setAt(o[head as string], rest, value) } as T;
}

export const pathId = (path: (string | number)[]) => `field-${path.join(".")}`;
