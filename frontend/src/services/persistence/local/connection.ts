import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type Connection<Schema extends DBSchema> = () => Promise<IDBPDatabase<Schema>>;

export function createConnection<Schema extends DBSchema>(
  name: string,
  createStores: (database: IDBPDatabase<Schema>) => void,
  version = 1,
): Connection<Schema> {
  let connection: Promise<IDBPDatabase<Schema>> | null = null;

  const reset = () => {
    connection = null;
  };

  const open = async () => {
    const database = await openDB<Schema>(name, version, {
      upgrade: createStores,

      blocking: () => {
        database.close();
        reset();
      },
      terminated: reset,
    });
    return database;
  };

  return () => {
    connection ??= open().catch((error: unknown) => {
      reset();
      throw error;
    });
    return connection;
  };
}
