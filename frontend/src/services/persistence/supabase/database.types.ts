export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '17.2';
  };
  public: {
    Tables: {
      ai_runs: {
        Row: {
          cost_usd: number;
          counts_toward_plan: boolean;
          duration_ms: number | null;
          error_code: string | null;
          id: string;
          input_tokens: number;
          is_guest: boolean;
          model: string | null;
          output_tokens: number;
          paid_by: string;
          service: string | null;
          started_at: string;
          status: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost_usd?: number;
          counts_toward_plan?: boolean;
          duration_ms?: number | null;
          error_code?: string | null;
          id?: string;
          input_tokens?: number;
          is_guest?: boolean;
          model?: string | null;
          output_tokens?: number;
          paid_by?: string;
          service?: string | null;
          started_at?: string;
          status?: string;
          user_id?: string | null;
        };
        Update: {
          cost_usd?: number;
          counts_toward_plan?: boolean;
          duration_ms?: number | null;
          error_code?: string | null;
          id?: string;
          input_tokens?: number;
          is_guest?: boolean;
          model?: string | null;
          output_tokens?: number;
          paid_by?: string;
          service?: string | null;
          started_at?: string;
          status?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      deleted_documents: {
        Row: {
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
        };
        ComputedFields: never;
        Insert: {
          asset_id?: string | null;
          content: NonNullable<Json>;
          deleted_at?: string;
          folder_id?: string | null;
          id: string;
          kind: string;
          owner_id?: string;
          page_count?: number | null;
          root_folder_id?: string | null;
          scene_asset_ids?: never;
          title: string;
        };
        Update: {
          asset_id?: string | null;
          content?: NonNullable<Json>;
          deleted_at?: string;
          folder_id?: string | null;
          id?: string;
          kind?: string;
          owner_id?: string;
          page_count?: number | null;
          root_folder_id?: string | null;
          scene_asset_ids?: never;
          title?: string;
        };
        Relationships: [];
      };
      deleted_folders: {
        Row: {
          deleted_at: string;
          id: string;
          name: string;
          owner_id: string;
          parent_id: string | null;
          root_folder_id: string;
        };
        ComputedFields: never;
        Insert: {
          deleted_at?: string;
          id: string;
          name: string;
          owner_id?: string;
          parent_id?: string | null;
          root_folder_id: string;
        };
        Update: {
          deleted_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          parent_id?: string | null;
          root_folder_id?: string;
        };
        Relationships: [];
      };
      document_versions: {
        Row: {
          document_id: string;
          id: string;
          owner_id: string;
          reason: string;
          saved_at: string;
          scene: NonNullable<Json>;
          scene_asset_ids: NonNullable<Json>;
          scene_hash: string;
        };
        ComputedFields: never;
        Insert: {
          document_id: string;
          id?: string;
          owner_id?: string;
          reason: string;
          saved_at?: string;
          scene: NonNullable<Json>;
          scene_asset_ids?: never;
          scene_hash: string;
        };
        Update: {
          document_id?: string;
          id?: string;
          owner_id?: string;
          reason?: string;
          saved_at?: string;
          scene?: NonNullable<Json>;
          scene_asset_ids?: never;
          scene_hash?: string;
        };
        Relationships: [];
      };
      documents: {
        Row: {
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
        };
        ComputedFields: never;
        Insert: {
          asset_id?: string | null;
          content: NonNullable<Json>;
          created_at?: string;
          folder_id?: string | null;
          id?: string;
          kind: string;
          owner_id?: string;
          page_count?: number | null;
          scene_asset_ids?: never;
          title: string;
          updated_at?: string;
        };
        Update: {
          asset_id?: string | null;
          content?: NonNullable<Json>;
          created_at?: string;
          folder_id?: string | null;
          id?: string;
          kind?: string;
          owner_id?: string;
          page_count?: number | null;
          scene_asset_ids?: never;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'documents_folder_id_owner_id_fkey';
            columns: ['folder_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'folders';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      folders: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          parent_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          parent_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          parent_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'folders_parent_id_owner_id_fkey';
            columns: ['parent_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'folders';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      plans: {
        Row: {
          ai_runs_per_month: number | null;
          created_at: string;
          id: string;
          name: string;
          storage_limit_mb: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ai_runs_per_month?: number | null;
          created_at?: string;
          id: string;
          name: string;
          storage_limit_mb?: number | null;
          updated_at?: string;
        };
        Update: {
          ai_runs_per_month?: number | null;
          created_at?: string;
          id?: string;
          name?: string;
          storage_limit_mb?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      pro_waitlist: {
        Row: {
          joined_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          joined_at?: string;
          user_id?: string;
        };
        Update: {
          joined_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string | null;
          id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      provider_credentials: {
        Row: {
          base_url: string | null;
          ciphertext: string;
          owner_id: string;
          provider: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          base_url?: string | null;
          ciphertext: string;
          owner_id?: string;
          provider: string;
          updated_at?: string;
        };
        Update: {
          base_url?: string | null;
          ciphertext?: string;
          owner_id?: string;
          provider?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      reading_permissions: {
        Row: {
          answered_at: string;
          is_granted: boolean;
          pseudonym: string;
          text_version: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string;
          is_granted: boolean;
          pseudonym?: string;
          text_version: number;
          user_id?: string;
        };
        Update: {
          answered_at?: string;
          is_granted?: boolean;
          pseudonym?: string;
          text_version?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      study_breaks: {
        Row: {
          created_at: string;
          duration_seconds: number;
          id: string;
          kind: string;
          notebook_id: string | null;
          owner_id: string;
          session_id: string | null;
          starts_at: string;
          target_seconds: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          kind: string;
          notebook_id?: string | null;
          owner_id?: string;
          session_id?: string | null;
          starts_at: string;
          target_seconds?: number | null;
        };
        Update: {
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          kind?: string;
          notebook_id?: string | null;
          owner_id?: string;
          session_id?: string | null;
          starts_at?: string;
          target_seconds?: number | null;
        };
        Relationships: [];
      };
      study_sessions: {
        Row: {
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
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          goals?: NonNullable<Json>;
          id?: string;
          notebook_id?: string | null;
          owner_id?: string;
          plan: string;
          planned_minutes?: number | null;
          reviewed_at?: string | null;
          starts_at: string;
          studied_seconds?: number;
          title: string;
        };
        Update: {
          created_at?: string;
          goals?: NonNullable<Json>;
          id?: string;
          notebook_id?: string | null;
          owner_id?: string;
          plan?: string;
          planned_minutes?: number | null;
          reviewed_at?: string | null;
          starts_at?: string;
          studied_seconds?: number;
          title?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean;
          created_at: string;
          current_period_end: string | null;
          current_period_start: string | null;
          plan_id: string;
          status: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_at_period_end?: boolean;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          plan_id?: string;
          status?: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          cancel_at_period_end?: boolean;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          plan_id?: string;
          status?: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'subscriptions_plan_id_fkey';
            columns: ['plan_id'];
            isOneToOne: false;
            referencedRelation: 'plans';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      account_usage: {
        Args: Record<PropertyKey, never>;
        Returns: {
          ai_runs_limit: number;
          ai_runs_used: number;
          period_end: string;
          period_start: string;
          plan_id: string;
          plan_name: string;
          storage_limit_bytes: number;
          storage_used_bytes: number;
        }[];
      };
      delete_from_trash: { Args: { item: string | null }; Returns: string[] };
      move_to_trash: { Args: { item: string }; Returns: undefined };
      reserve_ai_run: {
        Args: { account_id: string; run_id: string };
        Returns: {
          is_allowed: boolean;
          plan_name: string;
          renews_at: string;
          run_limit: number;
        }[];
      };
      restore_from_trash: { Args: { item: string }; Returns: string[] };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
