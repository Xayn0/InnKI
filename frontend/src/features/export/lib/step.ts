/** Called before each page of an export. It rejects when the export is cancelled. */
export type Step = (done: number, total: number) => Promise<void>;
