/** The text that explains an archive to somebody who unpacks it. */
import { env } from '@/config/env';

const ADDRESS = 'https://xayn0.github.io/InnKI/';

export function sharedReadme(exportedAt: string): string {
  return `Shared from InnKI ${env.appVersion} on ${exportedAt.slice(0, 10)} (${ADDRESS}).

This file is a ZIP archive. It holds only the shared documents and never any account data.

documents   Per document: a web page (.html), plain Markdown (.md) with regions and
            conversations for people and AI agents, and PNG pictures (with " - ai.png"
            highlighting AI-generated content when present).
files       Original PDFs and pasted pictures.
innki       The same documents in InnKI's own format. Drop this file anywhere on InnKI
            or choose "Open file" in the sidebar to open it.
`;
}

export function backupReadme(exportedAt: string): string {
  return `This is everything you have in InnKI ${env.appVersion}, downloaded on ${exportedAt.slice(0, 10)} (${ADDRESS}).

documents   Per document: a web page (.html), plain Markdown (.md) with regions and
            conversations, and PNG pictures (with " - ai.png" highlighting AI content).
files       Your PDFs and pictures.
innki       The same documents in the format of the app. Drop this file on InnKI, choose
            "Open file" in the sidebar, or go to Settings > Account > "Open a download".
account     Your account as InnKI knows it, if you have one.
study       The study sessions you booked or timed, with your goals, if there are any.
`;
}
