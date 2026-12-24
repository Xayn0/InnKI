/** Adds a document to an archive in the forms that people can read without InnKI: HTML, Markdown and PNG. */
import type { DocumentContent, DocumentMeta } from '@/services/persistence';
import { documentMarkdown, type PictureLink } from './documentMarkdown';
import { documentPage } from './documentPage';
import type { PathNames } from './format';
import type { OriginalFiles } from './OriginalFiles';
import { planDocumentPictures } from './planPictures';
import { renderAnnotatedPages } from './renderAnnotatedPages';
import { renderDocumentPictures } from './renderPictures';
import type { ZipBuilder } from './ZipBuilder';

interface ArchiveParts {
  zip: ZipBuilder;
  names: PathNames;
  files: OriginalFiles;
  exportedAt: string;
}

/** `directory` ends with a slash. The files of the document have to be in the archive already. */
export async function writeReadableCopies(
  document: DocumentMeta,
  content: DocumentContent,
  directory: string,
  { zip, names, files, exportedAt }: ArchiveParts,
): Promise<void> {
  const { scene } = content;
  const path = names.reserve(directory, document.title);
  const name = path.slice(directory.length);
  /** Returns the address for the other copies, which are in the same directory. */
  const addPicture = (suffix: string, png: Uint8Array): string => {
    zip.addBytes(`${path}${suffix}.png`, png);
    return encodeURIComponent(`${name}${suffix}.png`);
  };

  const planned = planDocumentPictures(document.kind, scene, files.has);
  const rendered = await renderDocumentPictures(scene, planned);
  const pictures = rendered.map(({ bounds, normal, ai }, index): PictureLink => {
    const part = rendered.length === 1 ? '' : ` - part ${index + 1}`;
    return {
      bounds,
      path: addPicture(part, normal),
      aiPath: ai && addPicture(`${part} - ai`, ai),
    };
  });

  const fileAddress = (assetId: string) => files.addressFrom(directory, assetId);
  zip.addText(
    `${path}.md`,
    documentMarkdown(document, content, { exportedAt, pictures, fileAddress }),
  );
  zip.addText(
    `${path}.html`,
    documentPage(document, content, {
      fileAddress,
      pageImages: await renderAnnotatedPages(scene, files.has),
      archive: { exportedAt, pictures, markdownPath: encodeURIComponent(`${name}.md`) },
    }),
  );
}
