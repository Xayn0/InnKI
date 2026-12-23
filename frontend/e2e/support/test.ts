/**
 * Playwright's `test`. It also fails when the app does something its security policy forbids, and the notice
 * before the first question to the assistant has been read, unless a test is about it.
 */
import { expect, test as base } from '@playwright/test';

export const test = base.extend<{ hasReadNotice: boolean; noticeRead: void; policyWatch: void }>({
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
