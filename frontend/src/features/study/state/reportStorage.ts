import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { StoredStudyReport } from '../model/reportTypes';

interface StudyReportsSchema extends DBSchema {
  reports: {
    key: string;
    value: StoredStudyReport;
  };
}

export interface ReportStorage {
  list(accountId: string | null): Promise<StoredStudyReport[]>;
  save(report: StoredStudyReport): Promise<void>;
  remove(id: string): Promise<void>;
}

const DEFAULT_DB_NAME = 'innki-study-reports';
const DB_VERSION = 1;

export function createReportStorage(name = DEFAULT_DB_NAME): ReportStorage {
  let connection: Promise<IDBPDatabase<StudyReportsSchema>> | null = null;

  const reset = () => {
    connection = null;
  };

  const open = async (): Promise<IDBPDatabase<StudyReportsSchema>> => {
    const db = await openDB<StudyReportsSchema>(name, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains('reports')) {
          database.createObjectStore('reports', { keyPath: 'id' });
        }
      },
      blocking() {
        db.close();
        reset();
      },
      terminated: reset,
    });
    return db;
  };

  const connect = (): Promise<IDBPDatabase<StudyReportsSchema>> => {
    connection ??= open().catch((error: unknown) => {
      reset();
      throw error;
    });
    return connection;
  };

  return {
    async list(accountId) {
      const db = await connect();
      const all = await db.getAll('reports');
      return all
        .filter((item) => (item.accountId ?? null) === accountId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },

    async save(report) {
      const db = await connect();
      await db.put('reports', report);
    },

    async remove(id) {
      const db = await connect();
      await db.delete('reports', id);
    },
  };
}

export const reportStorage: ReportStorage = createReportStorage();
