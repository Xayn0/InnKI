import { describe, expect, it } from 'vitest';
import { toAssetError, unwrap } from './errors';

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

  it('marks unmigrated history tables and history limits as unavailable', () => {
    expect(() =>
      unwrap({
        data: null,
        error: { code: 'PGRST205', message: 'Could not find the table public.document_versions' },
        status: 404,
      }),
    ).toThrow(/not available/);

    expect(() =>
      unwrap({
        data: null,
        error: {
          code: '23514',
          message: 'violates check constraint "document_versions_scene_size"',
        },
        status: 400,
      }),
    ).toThrow(/not enough room to store more history/);
  });
});
