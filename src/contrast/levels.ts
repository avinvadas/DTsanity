/**
 * Contrast compliance targets and the levels each one checks.
 *
 * WCAG 2.2 uses the same contrast formula as 2.1: a ratio from 1 to 21,
 * symmetric in text and background. APCA (the candidate method for WCAG 3)
 * gives a lightness contrast Lc that depends on which color is the text;
 * thresholds follow the APCA "bronze" readability guidance.
 */

export type ContrastTarget = 'wcag' | 'apca';
export type Metric = 'wcag' | 'apca';

export interface Level {
  id: string;
  metric: Metric;
  threshold: number;
  /** Full label, e.g. "AA text (4.5)". */
  label: string;
  /** Short name, e.g. "AA large". */
  short: string;
  /** Compact badge for narrow cells, e.g. "AA L". */
  badge: string;
}

export const TARGETS: { id: ContrastTarget; label: string }[] = [
  { id: 'wcag', label: 'WCAG 2.2' },
  { id: 'apca', label: 'APCA' },
];

/** How much contrast is required: standard, or enhanced for low vision. */
export type Strictness = 'standard' | 'enhanced';

/**
 * The contrast choices offered: a method and the level it requires, named as each method names it.
 * WCAG 2.2 has AA and AAA; APCA has no such levels, so its two are named by the text level they ask.
 */
export const TARGET_CHOICES: { target: ContrastTarget; level: Strictness; label: string }[] = [
  { target: 'wcag', level: 'standard', label: 'WCAG 2.2 AA' },
  { target: 'wcag', level: 'enhanced', label: 'WCAG 2.2 AAA' },
  { target: 'apca', level: 'standard', label: 'APCA Lc 60' },
  { target: 'apca', level: 'enhanced', label: 'APCA Lc 75' },
];

/** A method and level as offered, e.g. "WCAG 2.2 AAA". */
export const targetLabel = (target: ContrastTarget, level: Strictness): string =>
  TARGET_CHOICES.find((c) => c.target === target && c.level === level)?.label ?? target;

/** The level as its method names it, as the configuration file states it: "AA", "AAA", "Lc 60" or "Lc 75". */
export const levelName = (target: ContrastTarget, level: Strictness): string =>
  target === 'apca' ? (level === 'enhanced' ? 'Lc 75' : 'Lc 60') : level === 'enhanced' ? 'AAA' : 'AA';

/**
 * A level as a configuration file states it, and the method it names: "AA", "AAA", "Lc 60" or "Lc 75",
 * in any case and with or without the space; "standard" and "enhanced", as version 0.2.0 wrote them,
 * name no method. Undefined for anything else.
 */
export function levelFromName(v: unknown): { level: Strictness; target?: ContrastTarget } | undefined {
  if (typeof v !== 'string') return undefined;
  const k = v.replace(/\s+/g, '').toLowerCase();
  const known: Record<string, { level: Strictness; target?: ContrastTarget }> = {
    aa: { level: 'standard', target: 'wcag' },
    aaa: { level: 'enhanced', target: 'wcag' },
    lc60: { level: 'standard', target: 'apca' },
    lc75: { level: 'enhanced', target: 'apca' },
    standard: { level: 'standard' },
    enhanced: { level: 'enhanced' },
  };
  return known[k];
}

/**
 * The WCAG 2.2 level a ratio reaches for text or a UI part: AAA (7, 1.4.6) and AA (4.5, 1.4.3) for text;
 * AA (3, 1.4.11) for UI parts, where WCAG has no AAA. Text is taken as normal size: token files don't say.
 */
export const wcagGrade = (ratio: number, kind: 'text' | 'ui'): 'AAA' | 'AA' | 'Below AA' =>
  kind === 'text' ? (ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'Below AA') : ratio >= 3 ? 'AA' : 'Below AA';

const LEVELS: Record<ContrastTarget, Level[]> = {
  // AAA large text needs 4.5, the same as AA text, so it isn't listed apart.
  wcag: [
    { id: 'aaa', metric: 'wcag', threshold: 7, label: 'AAA text (7)', short: 'AAA', badge: 'AAA' },
    { id: 'aa', metric: 'wcag', threshold: 4.5, label: 'AA text (4.5)', short: 'AA', badge: 'AA' },
    { id: 'aa-large', metric: 'wcag', threshold: 3, label: 'AA large text & UI (3)', short: 'AA large', badge: 'AA L' },
  ],
  apca: [
    { id: 'lc75', metric: 'apca', threshold: 75, label: 'Lc 75 body text', short: 'Lc 75', badge: 'Lc75' },
    { id: 'lc60', metric: 'apca', threshold: 60, label: 'Lc 60 content text', short: 'Lc 60', badge: 'Lc60' },
    { id: 'lc45', metric: 'apca', threshold: 45, label: 'Lc 45 large text', short: 'Lc 45', badge: 'Lc45' },
    { id: 'lc30', metric: 'apca', threshold: 30, label: 'Lc 30 non-text & placeholder', short: 'Lc 30', badge: 'Lc30' },
  ],
};

/** A level by id, from any target. */
export const levelById = (id: string): Level | undefined => Object.values(LEVELS).flat().find((l) => l.id === id);

/** Levels for the selected targets, strictest first within each metric. */
export function levelsFor(targets: readonly ContrastTarget[]): Level[] {
  const order: ContrastTarget[] = ['wcag', 'apca'];
  return order.filter((t) => targets.includes(t)).flatMap((t) => LEVELS[t]);
}

export function metricsFor(levels: readonly Level[]): Metric[] {
  return [...new Set(levels.map((l) => l.metric))];
}

/** The strictest level a value passes, among `levels` of its metric. */
export function bestLevel(value: number, metric: Metric, levels: readonly Level[]): Level | undefined {
  return levels.filter((l) => l.metric === metric && value >= l.threshold).sort((a, b) => b.threshold - a.threshold)[0];
}
