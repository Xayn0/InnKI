import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { normalizePath, openZip } from './openNotebook';

describe('openZip', () => {
  it('finds the sections and tables of contents, and unpacks them', () => {
    const zip = zipSync({
      'Notebook\\Group\\Sec.one': strToU8('section'),
      'Notebook/Open Notebook.onetoc2': strToU8('order'),
      'Notebook/readme.txt': strToU8('text'),
    });
    const { sectionPaths, tocs, read } = openZip(zip);
    expect(sectionPaths).toEqual(['Notebook/Group/Sec.one']);
    expect(tocs.map(({ path }) => path)).toEqual(['Notebook/Open Notebook.onetoc2']);
    expect(read('Notebook/Group/Sec.one')).toHaveLength('section'.length);
  });

  it.each([
    ['without sections', zipSync({ 'readme.txt': strToU8('hi') }), 'No OneNote sections'],
    ['with a path that leads out of it', zipSync({ '../a.one': strToU8('a') }), 'unsafe file path'],
  ])('refuses a ZIP %s', (_, zip, message) => {
    expect(() => openZip(zip)).toThrow(message);
  });
});

it.each(['../escape.one', 'a/../../b.one', 'C:/evil.one', 'a\u0000.one', `${'a'.repeat(512)}.one`])(
  'refuses the path %j',
  (path) => {
    expect(() => normalizePath(path)).toThrow('unsafe file path');
  },
);
