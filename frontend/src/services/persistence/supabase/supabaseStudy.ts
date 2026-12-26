/** StudyRepository for signed-in users (Repository pattern), on the table `study_sessions`. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PersistenceError } from '../errors';
import type { StudyRepository } from '../types';
import type { Database } from './database.types';
import { throwIfFailed, unwrap } from './errors';
import { fetchAllPages } from './fetchAllPages';
import {
  STUDY_BREAK_COLUMNS,
  STUDY_COLUMNS,
  toStudyBreak,
  toStudyBreakInsert,
  toStudySession,
  toStudyUpdate,
} from './rows';

export function createSupabaseStudy(
  client: SupabaseClient<Database>,
  userId: string,
): StudyRepository {
  return {
    async listSessions() {
      const rows = await fetchAllPages((from, to) =>
        client.from('study_sessions').select(STUDY_COLUMNS).order('id').range(from, to),
      );
      return rows.map(toStudySession);
    },

    async addSession(session) {
      const row = {
        ...toStudyUpdate(session),
        id: session.id,
        owner_id: userId,
        title: session.title,
        plan: session.plan,
        starts_at: session.startsAt,
        studied_seconds: session.studiedSeconds,
      };
      const options = { onConflict: 'id', ignoreDuplicates: true };
      throwIfFailed(await client.from('study_sessions').upsert(row, options));
    },

    async updateSession(id, patch) {
      const response = await client
        .from('study_sessions')
        .update(toStudyUpdate(patch))
        .eq('id', id)
        .select('id');
      if (unwrap(response).length === 0) {
        throw new PersistenceError('not-found', 'This session no longer exists.');
      }
    },

    async recordStudied(id, seconds) {
      const response = await client
        .from('study_sessions')
        .update({ studied_seconds: seconds })
        .eq('id', id)
        .lt('studied_seconds', seconds);
      throwIfFailed(response);
    },

    async deleteSession(id) {
      throwIfFailed(await client.from('study_sessions').delete().eq('id', id));
    },

    async listBreaks() {
      const rows = await fetchAllPages((from, to) =>
        client.from('study_breaks').select(STUDY_BREAK_COLUMNS).order('id').range(from, to),
      );
      return rows.map(toStudyBreak);
    },

    async addBreak(studyBreak) {
      const options = { onConflict: 'id', ignoreDuplicates: true };
      throwIfFailed(
        await client.from('study_breaks').upsert(toStudyBreakInsert(studyBreak, userId), options),
      );
    },

    async recordBreak(id, seconds) {
      const response = await client
        .from('study_breaks')
        .update({ duration_seconds: seconds })
        .eq('id', id)
        .lt('duration_seconds', seconds);
      throwIfFailed(response);
    },

    async updateBreakTarget(id, targetSeconds) {
      const response = await client
        .from('study_breaks')
        .update({ target_seconds: targetSeconds })
        .eq('id', id);
      throwIfFailed(response);
    },

    async deleteBreak(id) {
      throwIfFailed(await client.from('study_breaks').delete().eq('id', id));
    },
  };
}
