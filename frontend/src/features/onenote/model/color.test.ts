import { describe, expect, it } from 'vitest';
import { decodeColorRef, isHighlighterStroke, mapHighlighterColor, mapPenColor } from './color';

describe('OneNote color mapping', () => {
  it('decodes Win32 COLORREF (0x00BBGGRR) correctly', () => {
    // 0x0020F3FA from Schnelle Notizen.one yellow highlighter
    expect(decodeColorRef(0x0020f3fa)).toEqual({ r: 0xfa, g: 0xf3, b: 0x20 });
    // 0x008B4F00 from onenote_desktop.one dark blue pen
    expect(decodeColorRef(0x008b4f00)).toEqual({ r: 0x00, g: 0x4f, b: 0x8b });
  });

  it('maps null and near-black colors to theme-aware ink.default', () => {
    expect(mapPenColor(null)).toBe('ink.default');
    expect(mapPenColor({ r: 0, g: 0, b: 0 })).toBe('ink.default');
    expect(mapPenColor({ r: 30, g: 30, b: 32 })).toBe('ink.default');
    expect(mapPenColor({ r: 64, g: 64, b: 64 })).toBe('ink.default'); // OneNote default charcoal pen
    expect(mapPenColor({ r: 128, g: 128, b: 128 })).toBe('#808080');
  });

  it('snaps standard palette colors and keeps custom colors as hex', () => {
    expect(mapPenColor({ r: 30, g: 90, b: 190 })).toBe('ink.blue');
    expect(mapPenColor({ r: 0, g: 79, b: 139 })).toBe('ink.blue');
    expect(mapPenColor({ r: 210, g: 40, b: 40 })).toBe('ink.red');
    expect(mapPenColor({ r: 20, g: 140, b: 70 })).toBe('ink.green');
    expect(mapPenColor({ r: 128, g: 40, b: 190 })).toBe('#8028be');
  });

  it('detects highlighter strokes via R2_MASKPEN or transparency', () => {
    expect(isHighlighterStroke({ raster_operation: 9, transparency: null, pen_tip: 1 })).toBe(true);
    expect(isHighlighterStroke({ raster_operation: 0, transparency: 127, pen_tip: 1 })).toBe(true);
    expect(isHighlighterStroke({ raster_operation: 0, transparency: null, pen_tip: 0 })).toBe(
      false,
    );
    expect(isHighlighterStroke({ raster_operation: null, transparency: 0, pen_tip: null })).toBe(
      false,
    );
  });

  it('maps highlighters to translucent InnKI swatches or translucent rgb', () => {
    expect(mapHighlighterColor({ r: 250, g: 243, b: 32 }, 127)).toBe('ink.highlight-yellow');
    expect(mapHighlighterColor({ r: 60, g: 220, b: 90 }, 127)).toBe('ink.highlight-green');
    expect(mapHighlighterColor({ r: 240, g: 70, b: 160 }, 127)).toBe('ink.highlight-pink');
    expect(mapHighlighterColor({ r: 80, g: 190, b: 250 }, 127)).toBe('rgb(80 190 250 / 0.36)');
  });
});
