/** Reads the findings report back: what the tests need to check that its short form loses nothing. */

/**
 * The token paths a written path stands for: `a.b.{c, d}` is `a.b.c` and `a.b.d`; `{a, b}.{c, d}`
 * is `a.c`, `a.d`, `b.c` and `b.d`; `x.{a, b}.{c, d}` the same under `x`.
 */
export function expand(name: string): string[] {
  const open = name.indexOf('{');
  const close = name.indexOf('}', open);
  // Braces stand for lists only between dots; a reference such as {a.b} is kept whole.
  if (open < 0 || close < 0 || !name.slice(open, close).includes(', ')) return [name];
  const rest = expand(name.slice(close + 1));
  return name
    .slice(open + 1, close)
    .split(', ')
    .flatMap((x) => rest.map((r) => `${name.slice(0, open)}${x}${r}`));
}

export interface Read {
  no: number;
  rule: string;
  /** The finding's whole line, its shared evidence put back, without its references. */
  line: string;
  /** The references on its line, where they aren't in the table. */
  refs?: string;
}

/** Every finding in a prompt, whole: evidence said once for several is put back on each. */
export function readFindings(text: string): Read[] {
  const out: Read[] = [];
  let rule: string | undefined;
  let shared: { from: number; to: number; has: string } | undefined;
  let tail = '';
  for (const l of text.split('\n')) {
    if (l.startsWith('## ')) {
      rule = /\[([a-z0-9-]+)\] \(\d+\)$/.exec(l)?.[1];
      shared = undefined;
      tail = '';
      continue;
    }
    if (l.startsWith('# ')) rule = undefined;
    if (!rule) continue;
    const once = /^For every finding here, (.*)\.$/.exec(l);
    if (once) tail = `; ${once[1]}`;
    const s = /^#(\d+) (?:to|and) #(\d+), each: (.*)\.$/.exec(l);
    if (s) shared = { from: Number(s[1]), to: Number(s[2]), has: s[3]! };
    const m = /^- #(\d+) (.*)$/.exec(l);
    if (!m) continue;
    const no = Number(m[1]);
    const at = m[2]!.search(/ (?:Simulated|References): /);
    let line = at < 0 ? m[2]! : m[2]!.slice(0, at);
    const refs = at < 0 ? undefined : m[2]!.slice(at);
    if (shared && no >= shared.from && no <= shared.to) line = `${line.slice(0, -1)}${rule.startsWith('contrast-') ? ': ' : ' '}${shared.has}.`;
    if (tail) line = `${line.slice(0, -1)}${tail}.`;
    out.push({ no, rule, line, ...(refs ? { refs } : {}) });
  }
  return out;
}

/** The table of references: what a token points at in a theme, or undefined where it holds its value. */
export function readReferences(text: string, title: string, themes: string[]): (token: string, theme: string | undefined) => string | undefined {
  const at = text.indexOf(`\n# ${title}\n`);
  const to = new Map<string, string>();
  for (const l of at < 0 ? [] : text.slice(at + 2).split('\n# ')[0]!.split('\n')) {
    const m = /^- (.*) → `([^`]+)`(?: \((.*)\))?$/.exec(l);
    if (!m) continue;
    // Theme names may hold commas: the longest first, each taken out of what is left.
    const names = (list: string) => themes.filter((t) => `, ${list}, `.includes(`, ${t}, `));
    const where = !m[3] ? [...themes, undefined] : m[3].startsWith('all themes but ') ? themes.filter((t) => !names(m[3]!.slice(15)).includes(t)) : names(m[3].replace(/ only$/, ''));
    for (const [, name] of m[1]!.matchAll(/`([^`]+)`/g)) for (const x of expand(name!)) for (const t of where) to.set(`${x}\u0000${t ?? ''}`, m[2]!);
  }
  return (token, theme) => to.get(`${token}\u0000${theme ?? ''}`);
}
