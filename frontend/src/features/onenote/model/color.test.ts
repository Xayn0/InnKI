import { describe, expect, it } from 'vitest';
import { decodeColorRef, isHighlighterStroke, mapHighlighterColor, mapPenColor } from './color';

describe('OneNote color mapping', () => {
  it('decodes Win32 COLORREF (0x00BBGGRR) correctly', () => {
    // 0x0020F3FA from Schnelle Notizen.one yellow highlighter
    expect(decodeColorRef(0x0020f3fa)).toEqual([0xfa, 0xf3, 0x20]);
    // 0x008B4F00 from onenote_desktop.one dark blue pen
    expect(decodeColorRef(0x008b4f00)).toEqual([0x00, 0x4f, 0x8b]);
  });

  it('maps null and near-black colors to theme-aware ink.default', () => {
    expect(mapPenColor(null)).toBe('ink.default');
    expect(mapPenColor([0, 0, 0])).toBe('ink.default');
    expect(mapPenColor([30, 30, 32])).toBe('ink.default');
    expect(mapPenColor([64, 64, 64])).toBe('ink.default'); // OneNote default charcoal pen
    expect(mapPenColor([128, 128, 128])).toBe('#808080');
  });

  it('snaps standard palette colors and keeps custom colors as hex', () => {
    expect(mapPenColor([30, 90, 190])).toBe('ink.blue');
    expect(mapPenColor([0, 79, 139])).toBe('ink.blue');
    expect(mapPenColor([210, 40, 40])).toBe('ink.red');
    expect(mapPenColor([20, 140, 70])).toBe('ink.green');
    expect(mapPenColor([128, 40, 190])).toBe('#8028be');
  });

  it('detects highlighter strokes via R2_MASKPEN or transparency', () => {
    expect(isHighlighterStroke({ raster_operation: 9, transparency: null })).toBe(true);
    expect(isHighlighterStroke({ raster_operation: 0, transparency: 127 })).toBe(true);
    expect(isHighlighterStroke({ raster_operation: 0, transparency: null })).toBe(false);
    expect(isHighlighterStroke({ raster_operation: null, transparency: 0 })).toBe(false);
  });

  it('maps highlighters to translucent InnKI swatches or translucent rgb', () => {
    expect(mapHighlighterColor([250, 243, 32], 127)).toBe('ink.highlight-yellow');
    expect(mapHighlighterColor([60, 220, 90], 127)).toBe('ink.highlight-green');
    expect(mapHighlighterColor([240, 70, 160], 127)).toBe('ink.highlight-pink');
    expect(mapHighlighterColor([80, 190, 250], 127)).toBe('rgb(80 190 250 / 0.36)');
  });
});
