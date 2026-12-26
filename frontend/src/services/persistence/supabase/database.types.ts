export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type TableDef<
  Row extends Record<string, unknown>,
  RequiredInsert extends keyof Row = never,
  OmittedInsert extends keyof Row = never,
  Relationships extends ReadonlyArray<{
    foreignKeyName: string;
    columns: string[];
    isOneToOne?: boolean;
    referencedRelation: string;
    referencedColumns: string[];
  }> = [],
> = {
  Row: Row;
  ComputedFields: never;
  Insert: Omit<Partial<Row>, RequiredInsert | OmittedInsert> &
    Pick<Row, RequiredInsert> & { [K in OmittedInsert]?: never };
  Update: Omit<Partial<Row>, OmittedInsert> & { [K in OmittedInsert]?: never };
  Relationships: [...Relationships];
};

type PublicTables = {
  deleted_documents: TableDef<
    {
      asset_id: string | null;
      content: NonNullable<Json>;
      deleted_at: string;
      folder_id: string | null;
      id: string;
      kind: string;
      owner_id: string;
      page_count: number | null;
      root_folder_id: string | null;
      scene_asset_ids: NonNullable<Json>;
      title: string;
    },
    'content' | 'id' | 'kind' | 'title',
    'scene_asset_ids'
  >;
  deleted_folders: TableDef<
    {
      deleted_at: string;
      id: string;
      name: string;
      owner_id: string;
      parent_id: string | null;
      root_folder_id: string;
    },
    'id' | 'name' | 'root_folder_id'
  >;
  document_versions: TableDef<
    {
      document_id: string;
      id: string;
      owner_id: string;
      reason: string;
      saved_at: string;
      scene: NonNullable<Json>;
      scene_asset_ids: NonNullable<Json>;
      scene_hash: string;
    },
    'document_id' | 'reason' | 'scene' | 'scene_hash',
    'scene_asset_ids'
  >;
  documents: TableDef<
    {
      asset_id: string | null;
      content: NonNullable<Json>;
      created_at: string;
      folder_id: string | null;
      id: string;
      kind: string;
      owner_id: string;
      page_count: number | null;
      scene_asset_ids: NonNullable<Json>;
      title: string;
      updated_at: string;
    },
    'content' | 'kind' | 'title',
    'scene_asset_ids',
    [
      {
        foreignKeyName: 'documents_folder_id_owner_id_fkey';
        columns: ['folder_id', 'owner_id'];
        isOneToOne: false;
        referencedRelation: 'folders';
        referencedColumns: ['id', 'owner_id'];
      },
    ]
  >;
  folders: TableDef<
    {
      created_at: string;
      id: string;
      name: string;
      owner_id: string;
      parent_id: string | null;
      updated_at: string;
    },
    'name',
    never,
    [
      {
        foreignKeyName: 'folders_parent_id_owner_id_fkey';
        columns: ['parent_id', 'owner_id'];
        isOneToOne: false;
        referencedRelation: 'folders';
        referencedColumns: ['id', 'owner_id'];
      },
    ]
  >;
  plans: TableDef<
    {
      ai_runs_per_month: number | null;
      created_at: string;
      id: string;
      name: string;
      storage_limit_mb: number | null;
      updated_at: string;
    },
    'id' | 'name'
  >;
  pro_waitlist: TableDef<{ joined_at: string; user_id: string }>;
  profiles: TableDef<
    {
      avatar_url: string | null;
      created_at: string;
      display_name: string | null;
      id: string;
      updated_at: string;
    },
    'id'
  >;
  reading_permissions: TableDef<
    {
      answered_at: string;
      is_granted: boolean;
      pseudonym: string;
      text_version: number;
      user_id: string;
    },
    'is_granted' | 'text_version'
  >;
  study_breaks: TableDef<
    {
      created_at: string;
      duration_seconds: number;
      id: string;
      kind: string;
      notebook_id: string | null;
      owner_id: string;
      session_id: string | null;
      starts_at: string;
      target_seconds: number | null;
    },
    'kind' | 'starts_at'
  >;
  study_sessions: TableDef<
    {
      created_at: string;
      goals: NonNullable<Json>;
      id: string;
      notebook_id: string | null;
      owner_id: string;
      plan: string;
      planned_minutes: number | null;
      reviewed_at: string | null;
      starts_at: string;
      studied_seconds: number;
      title: string;
    },
    'plan' | 'starts_at' | 'title'
  >;
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: '17.2' };
  public: {
    Tables: PublicTables;
    Views: Record<string, never>;
    Functions: {
      delete_from_trash: { Args: { item: string | null }; Returns: string[] };
      move_to_trash: { Args: { item: string }; Returns: undefined };
      restore_from_trash: { Args: { item: string }; Returns: string[] };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof PublicTables> = PublicTables[T]['Row'];
export type TablesInsert<T extends keyof PublicTables> = PublicTables[T]['Insert'];
export type TablesUpdate<T extends keyof PublicTables> = PublicTables[T]['Update'];
