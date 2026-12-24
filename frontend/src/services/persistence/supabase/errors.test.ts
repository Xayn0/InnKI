import { describe, expect, it } from 'vitest';
import { throwIfFailed, toAssetError, unwrap } from './errors';

/** The answers were recorded from the hosted project. */
describe('the limits of an account', () => {
  it('says so when a document is too large', () => {
    const error = {
      code: '23514',
      message:
        'new row for relation "documents" violates check constraint "documents_content_size"',
    };
    expect(() => unwrap({ data: null, error, status: 400 })).toThrow(/too large for your account/);
  });

  it('says so when there is no room for more documents', () => {
    const error = { code: '23514', message: 'documents_limit' };
    expect(() => unwrap({ data: null, error, status: 400 })).toThrow(/no room for more drafts/);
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

describe('Recently deleted', () => {
  it('says so when something does not fit', () => {
    const error = { code: '23514', message: 'trash_limit' };
    expect(() => throwIfFailed({ data: null, error, status: 400 })).toThrow(
      expect.objectContaining({ code: 'unavailable', message: expect.stringMatching(/room/) }),
    );
  });

  it('is unavailable until the database has its tables and functions', () => {
    const error = { code: 'PGRST202', message: 'Could not find the function' };
    expect(() => throwIfFailed({ data: null, error, status: 404 })).toThrow(
      expect.objectContaining({ code: 'unavailable' }),
    );
  });
});
