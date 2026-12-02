/** JSON as people read it: indented, with anything short enough kept on one line. */
export function prettyJson(v: unknown, width = 64, indent = ''): string {
  const inline = (x: unknown): string => {
    if (Array.isArray(x)) return x.length ? `[${x.map(inline).join(', ')}]` : '[]';
    if (x && typeof x === 'object') {
      const entries = Object.entries(x);
      return entries.length ? `{ ${entries.map(([k, y]) => `${JSON.stringify(k)}: ${inline(y)}`).join(', ')} }` : '{}';
    }
    return JSON.stringify(x) ?? String(x);
  };
  const line = inline(v);
  if (!v || typeof v !== 'object' || indent.length + line.length <= width) return line;
  const inner = `${indent}  `;
  const parts = Array.isArray(v)
    ? v.map((x) => prettyJson(x, width, inner))
    : Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${prettyJson(x, width, inner)}`);
  const [open, close] = Array.isArray(v) ? '[]' : '{}';
  return `${open}\n${parts.map((p) => inner + p).join(',\n')}\n${indent}${close}`;
}

/** Which lines of `text` aren't in `base`, in order (by their longest common subsequence). A comma at the end doesn't count. */
export function changedLines(base: string, text: string): boolean[] {
  const a = base.split('\n').map((l) => l.replace(/,$/, ''));
  const b = text.split('\n').map((l) => l.replace(/,$/, ''));
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i]![j] = a[i] === b[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const changed = b.map(() => true);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      changed[j] = false;
      i++;
      j++;
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return changed;
}

/** The color values in a piece of pretty JSON, each with the line it starts on: color objects, and CSS color strings (aside from an object's own `hex`). */
export function colorValues(code: string): { line: number; value: unknown }[] {
  const out: { line: number; value: unknown }[] = [];
  const open: { at: number; line: number }[] = [];
  let line = 0;
  // Strings are read whole, so a brace inside one (a reference) isn't taken for an object's.
  for (const m of code.matchAll(/"(?:[^"\\]|\\.)*"|[{}\n]/g)) {
    const t = m[0];
    if (t === '\n') line++;
    else if (t === '{') open.push({ at: m.index, line });
    else if (t === '}') {
      const start = open.pop();
      if (!start) continue;
      const text = code.slice(start.at, m.index + 1);
      if (!text.includes('"colorSpace"')) continue;
      const value: unknown = JSON.parse(text);
      if (value && typeof value === 'object' && 'colorSpace' in value) out.push({ line: start.line, value });
    } else if (/^"(#[\da-f]{3,8}|[a-z-]+\(.*\))"$/i.test(t) && !/"hex":\s*$/.test(code.slice(0, m.index))) out.push({ line, value: JSON.parse(t) });
  }
  return out;
}
