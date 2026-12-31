import { describe, expect, it } from 'vitest';
import { closestWeight, fontUrl, inLibrary, resolveStack, sampleStack } from '../src/fonts/resolve';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { componentFamilies, styleCss, textFamilies } from '../src/semantic/typography';
import { analyze } from '../src/validate';
import { loadText } from './helpers';

describe('the typeface a sample is shown in', () => {
  const has = (...names: string[]) => (f: string) => names.includes(f);

  it('is the first one the browser has, in the order of the tokens', () => {
    expect(resolveStack(['Inter', 'Arial', 'sans-serif'], has('Inter', 'Arial'))).toEqual({ wanted: 'Inter', shown: 'Inter' });
    expect(resolveStack(['Acme Sans', 'Arial', 'sans-serif'], has('Arial'))).toEqual({ wanted: 'Acme Sans', shown: 'Arial' });
    expect(resolveStack(['Acme Sans', 'sans-serif'], has())).toEqual({ wanted: 'Acme Sans', shown: 'sans-serif' });
    expect(resolveStack(['Acme Sans'], has())).toEqual({ wanted: 'Acme Sans' });
  });

  it('can come from the online library only when it stands before the fallback shown', () => {
    expect(resolveStack(['Inter', 'Arial'], has('Arial'))).toEqual({ wanted: 'Inter', shown: 'Arial', online: 'Inter' });
    expect(resolveStack(['Arial', 'Inter'], has('Arial'))).toEqual({ wanted: 'Arial', shown: 'Arial' });
  });

  it('is looked up in the library by its public name, in any case, and never guessed', () => {
    expect(inLibrary('ibm plex sans')?.name).toBe('IBM Plex Sans');
    expect(inLibrary('Acme Sans')).toBeUndefined();
    expect(fontUrl('IBM Plex Sans', 600)).toBe('https://fonts.bunny.net/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2');
    expect(closestWeight([400, 700], 600)).toBe(700);
  });

  it('ends in the same kind of typeface when the tokens name no fallback', () => {
    expect(sampleStack(['Acme Sans'])).toEqual(['Acme Sans', 'sans-serif']);
    expect(sampleStack(['Merriweather'])).toEqual(['Merriweather', 'serif']);
    expect(sampleStack(['IBM Plex Mono'])).toEqual(['IBM Plex Mono', 'monospace']);
    expect(sampleStack(['Georgia'])).toEqual(['Georgia', 'serif']);
    expect(sampleStack(['Acme', 'serif'])).toEqual(['Acme', 'serif']);
  });

  it('for color pairs is that of the body text', () => {
    const style = (f: string) => ({ $value: { fontFamily: f, fontSize: { value: 16, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 } });
    const of = (set: object) => textFamilies(analyze([loadText(JSON.stringify(set))], DEFAULT_SETTINGS));
    expect(of({ type: { $type: 'typography', heading: { 1: style('Georgia'), 2: style('Georgia') }, body: style('Acme Sans'), code: style('Menlo') } })).toEqual(['Acme Sans']);
    expect(of({ font: { $type: 'fontFamily', mono: { $value: 'Menlo' }, heading: { $value: 'Georgia' }, body: { $value: ['Acme Sans', 'Arial'] } } })).toEqual(['Acme Sans', 'Arial']);
    expect(of({ size: { $type: 'dimension', s: { $value: { value: 1, unit: 'px' } } } })).toBeUndefined();
  });

  it('for a component’s pairs is what the component gives that text', () => {
    const c = { $value: { colorSpace: 'srgb', components: [0, 0, 0] } };
    const style = (f: string) => ({ $value: { fontFamily: f, fontSize: { value: 16, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 } });
    const m = analyze([loadText(JSON.stringify({
      component: {
        card: { text: { $type: 'color', title: c, body: c, other: c }, typography: { $type: 'typography', title: style('Georgia'), body: style('Arial') } },
        button: { text: { $type: 'color', default: c }, font: { $type: 'fontFamily', $value: 'Verdana' } },
        badge: { text: { $type: 'color', default: c } },
      },
    }))], DEFAULT_SETTINGS);
    expect(componentFamilies(m, 'component.card.text.title')).toEqual(['Georgia']);
    expect(componentFamilies(m, 'component.card.text.body')).toEqual(['Arial']);
    // Two typefaces fit as well: neither is guessed.
    expect(componentFamilies(m, 'component.card.text.other')).toBeUndefined();
    expect(componentFamilies(m, 'component.button.text.default')).toEqual(['Verdana']);
    expect(componentFamilies(m, 'component.badge.text.default')).toBeUndefined();
  });

  it('keeps the system’s own families as keywords', () => {
    expect(styleCss({ fontFamily: ['Acme Sans', '-apple-system', 'sans-serif'] }).fontFamily).toBe('"Acme Sans", -apple-system, sans-serif');
  });
});
