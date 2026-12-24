import type { ReactNode } from 'react';

/** How to get a file out of OneNote, which depends on where people use it. */
export function ExportHelp() {
  return (
    <div className="space-y-2 rounded-md bg-surface-sidebar p-3 text-xs leading-relaxed text-fg-muted">
      <p className="font-medium text-fg">How to get your file from OneNote</p>
      <ul className="list-disc space-y-1 pl-4">
        <ExportWay where="OneNote on Windows">
          File → Export → Notebook (<Extension name=".onepkg" />) or Section (
          <Extension name=".one" />
          ).
        </ExportWay>
        <ExportWay where="OneNote on the web">
          right-click a notebook → Export notebook (<Extension name=".zip" />, personal accounts
          only).
        </ExportWay>
        <ExportWay where="Other devices or school web accounts">
          export a PDF in OneNote and use Upload PDF instead.
        </ExportWay>
      </ul>
    </div>
  );
}

function ExportWay({ where, children }: { where: string; children: ReactNode }) {
  return (
    <li>
      <span className="font-medium text-fg">{where}:</span> {children}
    </li>
  );
}

function Extension({ name }: { name: string }) {
  return <code className="font-mono">{name}</code>;
}
