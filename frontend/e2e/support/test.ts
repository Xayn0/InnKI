import { expect, test as base } from '@playwright/test';

export const test = base.extend<{
  hasReadNotice: boolean;
  noticeRead: void;
  policyWatch: void;
  ownClipboardData: void;
}>({
  hasReadNotice: [true, { option: true }],
  noticeRead: [
    async ({ page, hasReadNotice }, runTest) => {
      if (hasReadNotice) {
        await page.addInitScript(() => localStorage.setItem('innki.assistant-notice', '2'));
      }
      await runTest();
    },
    { auto: true },
  ],
  ownClipboardData: [
    async ({ page }, runTest) => {
      await page.addInitScript(() => {
        window.ClipboardEvent = class extends ClipboardEvent {
          constructor(type: string, init?: ClipboardEventInit) {
            super(type, init);
            const data = init?.clipboardData;
            if (data) Object.defineProperty(this, 'clipboardData', { value: data });
          }
        };
      });
      await runTest();
    },
    { auto: true },
  ],
  policyWatch: [
    async ({ page }, runTest) => {
      const violations: string[] = [];
      page.on('console', (message) => {
        if (message.text().includes('Content Security Policy')) violations.push(message.text());
      });
      await runTest();
      expect(violations).toEqual([]);
    },
    { auto: true },
  ],
});
