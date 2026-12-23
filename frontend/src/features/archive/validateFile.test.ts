import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sniffMimeType, validateAssetBytes } from './validateFile';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const GIF = strToU8('GIF89a\x01\x00\x01\x00');
const WEBP = strToU8('RIFF\x24\x00\x00\x00WEBP');
const AVIF = new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
const PDF = strToU8('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

describe('sniffMimeType', () => {
  it('recognizes safe raster images and PDFs by magic bytes', () => {
    expect(sniffMimeType(PNG)).toBe('image/png');
    expect(sniffMimeType(JPEG)).toBe('image/jpeg');
    expect(sniffMimeType(GIF)).toBe('image/gif');
    expect(sniffMimeType(WEBP)).toBe('image/webp');
    expect(sniffMimeType(AVIF)).toBe('image/avif');
    expect(sniffMimeType(PDF)).toBe('application/pdf');
  });

  it('rejects SVG, HTML, scripts and random text', () => {
    expect(sniffMimeType(strToU8('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffMimeType(strToU8('<!doctype html><script>alert(1)</script>'))).toBeNull();
    expect(sniffMimeType(strToU8('plain text file'))).toBeNull();
  });
});

describe('validateAssetBytes', () => {
  it('accepts matching types and rejects mismatched or dangerous types', () => {
    expect(validateAssetBytes(PNG, 'image', 'image/png')).toBe('image/png');
    expect(validateAssetBytes(PDF, 'pdf', 'application/pdf')).toBe('application/pdf');
    expect(() => validateAssetBytes(PNG, 'pdf', 'application/pdf')).toThrow();
    expect(() => validateAssetBytes(PDF, 'image', 'image/png')).toThrow();
    expect(() => validateAssetBytes(PNG, 'image', 'image/svg+xml')).toThrow();
  });
});
