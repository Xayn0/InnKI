/** Playwright's `test`. It also fails when the app does something its security policy forbids. */
import { expect, test as base } from '@playwright/test';

export const test = base.extend<{ policyWatch: void }>({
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
