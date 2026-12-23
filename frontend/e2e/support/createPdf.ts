/** Writes a small but valid PDF: one page per entry, with the given lines of text. */
export function createPdf(pages: string[][]): Buffer {
  const pageId = (index: number) => 4 + 2 * index;
  const pageIds = pages.map((_, index) => `${pageId(index)} 0 R`);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((lines, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageId(index) + 1} 0 R ` +
        '/Resources << /Font << /F1 3 0 R >> >> >>',
      textStream(lines),
    ]),
  ];

  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const tableStart = file.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${tableStart}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
}

function textStream(lines: string[]): string {
  const shown = lines.map((text) => `<${Buffer.from(text, 'latin1').toString('hex')}> Tj T*`);
  const stream = `BT /F1 18 Tf 72 720 Td 28 TL ${shown.join(' ')} ET`;
  return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
}
