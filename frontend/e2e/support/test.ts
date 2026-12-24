/**
 * Playwright's `test`. It also fails when the app does something its security policy forbids, and the notice
 * before the first question to the assistant has been read, unless a test is about it. Tests can paste
 * and copy with events of their own in every browser.
 */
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
      // Firefox gives an event that a page makes an empty clipboard instead of the one passed in.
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
