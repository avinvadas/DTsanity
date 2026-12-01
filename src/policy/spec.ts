import { BASIS } from './basis';

/**
 * Where a DTCG rule lives in the 2025.10 reports, to link a finding to it and
 * preview it on hover. The summaries are DTsanity's own short reading of each
 * section, in plain words; the link leads to the full text.
 */

const REPORT = 'https://www.designtokens.org/tr/2025.10';

interface Section {
  /** The anchor in the report's page. */
  id: string;
  title: string;
  summary: string;
}

const FORMAT: Record<string, Section> = {
  '4': { id: 'file-format', title: 'File format', summary: 'Token files are JSON files that follow the structure the format describes.' },
  '5.1': { id: 'name-and-value', title: 'Name and value', summary: 'An object with a $value is a token, and its key is the token’s name. Every token needs both a name and a $value.' },
  '5.1.1': { id: 'character-restrictions', title: 'Character restrictions', summary: 'Token and group names can’t start with $, which is kept for the format’s own properties, and can’t contain {, } or a period anywhere.' },
  '5.2.1': { id: 'description', title: 'Description', summary: '$description is optional. When it’s there, it must be a plain string.' },
  '5.2.2': { id: 'type-0', title: 'Type', summary: 'Every token has a clear type: its own $type, the type of the token it points at, or the $type of its closest group that has one. A token whose type can’t be worked out is invalid.' },
  '5.2.3': { id: 'extensions', title: 'Extensions', summary: '$extensions is an object for tool- or team-specific data, each under its own key. Reverse domain names (com.example.tool) are recommended to avoid clashes.' },
  '5.2.4': { id: 'deprecated', title: 'Deprecated', summary: '$deprecated marks a token as deprecated: true, a string explaining why, or false.' },
  '6.1': { id: 'group-structure', title: 'Group structure', summary: 'An object without $value is a group. An object can’t be both: one with a $value and child tokens or groups is an error.' },
  '6.4': { id: 'extending-groups', title: 'Extending groups', summary: 'A group can take tokens and properties from another group with $extends. $extends must point at a group, never a token.' },
  '6.4.4': { id: 'circular-reference-prevention', title: 'Circular reference prevention', summary: 'Groups can’t extend each other in a loop.' },
  '6.4.5': { id: 'supported-reference-formats', title: 'Supported reference formats', summary: '$extends takes the same kinds of references as token aliases.' },
  '6.4.6': { id: 'error-conditions', title: 'Error conditions ($extends)', summary: 'Tools report an $extends that can’t be found, points at something that isn’t a group, or loops.' },
  '6.5': { id: 'empty-groups', title: 'Empty groups', summary: 'Groups may be empty. They do no harm, but a token missing its $value can be mistaken for an empty group.' },
  '7.1.1': { id: 'curly-brace-syntax-token-references', title: 'Curly brace syntax', summary: 'A reference in curly braces, like {color.blue}, points at a whole token and takes its $value. It can’t point at a group or at part of a value.' },
  '7.1.2': { id: 'json-pointer-syntax-required-support', title: 'JSON Pointer syntax', summary: '$ref takes a JSON Pointer (#/color/blue/$value) and can reach into part of a value.' },
  '7.2': { id: 'reference-resolution', title: 'Reference resolution', summary: 'A reference is looked up when a value is needed, so the token it points at has to exist.' },
  '7.2.3': { id: 'circular-references', title: 'Circular references', summary: 'References can’t loop. In a loop, no token in it has a known value.' },
  '7.4.5': { id: 'error-conditions-0', title: 'Error conditions (references)', summary: 'Tools report malformed references, paths that don’t exist, braces that point at something other than a token, loops, and values of the wrong type.' },
  '8': { id: 'types', title: 'Types', summary: 'Every token uses one of the types the format defines, and its value follows that type’s rules.' },
};

const COLOR: Record<string, Section> = {
  '4.1': { id: 'format', title: 'Color format', summary: 'A color’s $value is an object: a colorSpace, its components (numbers, or "none"), and optionally alpha (0 to 1) and a hex fallback.' },
};

export interface SpecLink {
  url: string;
  /** "DTCG 5.1": what the link shows. */
  label: string;
  /** "Format 5.1 Name and value". */
  title: string;
  summary: string;
  required: boolean;
}

/** The DTCG section a rule stands on (the first, when it cites several), or nothing for a rule that isn't DTCG's. */
export function specLink(code: string): SpecLink | undefined {
  const b = BASIS[code];
  if (!b || b.source !== 'DTCG') return undefined;
  const m = /^(Format|Color) ([\d.]+)/.exec(b.ref);
  if (!m) return undefined;
  const [, module, num] = m as unknown as [string, 'Format' | 'Color', string];
  const s = (module === 'Format' ? FORMAT : COLOR)[num];
  if (!s) return undefined;
  return {
    url: `${REPORT}/${module === 'Format' ? 'format' : 'color'}/#${s.id}`,
    label: `DTCG ${module === 'Color' ? 'Color ' : ''}${num}`,
    title: `${module} ${num} ${s.title}`,
    summary: s.summary,
    required: b.standing === 'required',
  };
}
