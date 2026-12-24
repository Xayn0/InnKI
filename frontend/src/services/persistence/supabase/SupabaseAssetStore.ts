/** AssetStore for signed-in users: the private `assets` bucket, one folder per user. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { rememberFile } from '../recentFiles';
import type { AssetStore } from '../types';
import type { Database } from './database.types';
import { toAssetError } from './errors';

const BUCKET = 'assets';

export class SupabaseAssetStore implements AssetStore {
  private readonly client: SupabaseClient<Database>;
  private readonly userId: string;

  constructor(client: SupabaseClient<Database>, userId: string) {
    this.client = client;
    this.userId = userId;
  }

  async put(file: Blob, options: { contentType: string; id?: string }): Promise<string> {
    const id = options.id ?? crypto.randomUUID();
    // For a Blob, supabase-js sends the Blob's own type and ignores its `contentType` option.
    const typedFile = new Blob([file], { type: options.contentType });
    const { error } = await this.bucket.upload(this.path(id), typedFile, {
      // Uploading the same id again must succeed, so that an interrupted import can be retried.
      upsert: true,
    });
    if (error) throw toAssetError(error);
    return id;
  }

  async get(assetId: string): Promise<Blob> {
    const { data, error } = await this.bucket.download(this.path(assetId));
    if (error) throw toAssetError(error);
    rememberFile(assetId, data);
    return data;
  }

  async delete(assetId: string): Promise<void> {
    const { error } = await this.bucket.remove([this.path(assetId)]);
    if (error) throw toAssetError(error);
  }

  /** Lists stored asset ids older than `cutoffMs`, for cleaning up files after DB rows expired. */
  async listOlderThan(cutoffMs: number): Promise<string[]> {
    const { data, error } = await this.bucket.list(this.userId, { limit: 1000 });
    if (error || !data) return [];
    return data
      .filter((entry) => {
        if (!entry.id) return false;
        const stamp = Date.parse(entry.updated_at || entry.created_at || '');
        return !Number.isNaN(stamp) && stamp < cutoffMs;
      })
      .map((entry) => entry.name);
  }

  private get bucket() {
    return this.client.storage.from(BUCKET);
  }

  /** The storage policies only allow access to paths that start with the caller's user id. */
  private path(assetId: string): string {
    return `${this.userId}/${assetId}`;
  }
}
