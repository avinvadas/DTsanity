/**
 * A result kept while what it was made from stays the same. Two are kept: the
 * page's own, and the files as first loaded, which the comparison draws beside it.
 */
export function keep<R>(size = 2): (key: unknown[], make: () => R) => R {
  let held: { key: unknown[]; result: R }[] = [];
  return (key, make) => {
    const hit = held.find((c) => c.key.every((k, i) => k === key[i]));
    if (hit) return hit.result;
    const result = make();
    held = [{ key, result }, ...held].slice(0, size);
    return result;
  };
}
