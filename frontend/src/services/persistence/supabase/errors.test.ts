import { describe, expect, it } from 'vitest';
import { toAssetError, unwrap } from './errors';

/** Both answers were recorded from the hosted project. */
describe('the limits of an account', () => {
  it('says so when a document is too large', () => {
    const error = {
      code: '23514',
      message:
        'new row for relation "documents" violates check constraint "documents_content_size"',
    };
    expect(() => unwrap({ data: null, error, status: 400 })).toThrow(/too large for your account/);
  });

  it('says so when there is no room for another file', () => {
    const error = Object.assign(new Error('new row violates row-level security policy'), {
      status: 400,
      statusCode: '403',
    });
    expect(toAssetError(error)).toMatchObject({
      code: 'file-rejected',
      message: expect.stringContaining('storage of your account is full'),
    });
  });
});
