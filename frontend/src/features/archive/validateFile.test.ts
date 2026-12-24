import { strToU8 } from 'fflate';
import { expect, it } from 'vitest';
import { PDF, PNG } from './testFixtures';
import { checkFile } from './validateFile';

it.each([
  ['image/png', PNG],
  ['image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])],
  ['image/gif', strToU8('GIF89a\x01\x00\x01\x00')],
  ['image/webp', strToU8('RIFF\x24\x00\x00\x00WEBP')],
  ['image/avif', strToU8('\0\0\0\x1cftypavif')],
  ['image/avif', strToU8('\0\0\0\x1cftypmoov\0\0\0\0isomavis')],
])('finds out that a picture is %s, whatever type it claims to have', (type, bytes) => {
  expect(checkFile(bytes, 'image', 'image/png')).toBe(type);
  expect(checkFile(bytes, 'image', '')).toBe(type);
});

it('accepts a PDF with stray bytes before it', () => {
  const pdf = new Uint8Array([0x0a, 0x0a, ...PDF]);
  expect(checkFile(pdf, 'pdf', 'Application/PDF ')).toBe('application/pdf');
});

it('refuses other files', () => {
  expect(() => checkFile(strToU8('plain text'), 'image', '')).toThrow('invalid or unsupported');
  expect(() => checkFile(new Uint8Array(), 'image', '')).toThrow('invalid or unsupported');
  expect(() => checkFile(strToU8('\0\0\0\x1cftypheic'), 'image', '')).toThrow('unsupported');
});
