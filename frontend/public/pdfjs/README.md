# pdf.js runtime assets

Copied unchanged from `node_modules/pdfjs-dist` (6.5.438). The pdf.js worker fetches them on demand;
nothing here is part of the JavaScript bundle. Paths are configured in
`src/features/pdf/document/pdfjs.ts`.

| Folder            | Needed for                                                                   |
| ----------------- | ---------------------------------------------------------------------------- |
| `cmaps/`          | Text in PDFs that use predefined CJK encodings                               |
| `standard_fonts/` | PDFs that rely on Helvetica, Times, Courier or Symbol without embedding them |
| `wasm/`           | JBIG2 and JPEG 2000 images (common in scans) and ICC color conversion        |
| `iccs/`           | CMYK colors                                                                  |

Left out on purpose: `quickjs-eval.*` (form scripting) and `*_nowasm_fallback.js` (browsers without
WebAssembly).

When upgrading `pdfjs-dist`, copy the same files again and update the version above.
