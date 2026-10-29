export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: { Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  pgbouncer: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      get_auth: {
        Args: { p_usename: string };
        Returns: {
          password: string;
          username: string;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  pgmq: {
    Tables: {
      a_playaos_admin_notification_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_admin_notification_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_analytics_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_analytics_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_bm_embed_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_bm_embed_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_bm_sync_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_bm_sync_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_email_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_email_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_discount_cleanup_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_discount_cleanup_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_orphan_cleanup_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_orphan_cleanup_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_refund_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_refund_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_replay_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_givebutter_replay_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_outbound_webhook_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_outbound_webhook_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_photo_export_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_photo_export_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_push_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_push_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_webhook_side_effects_dlq: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      a_playaos_webhook_side_effects_queue: {
        Row: {
          archived_at: string;
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id: number;
          read_ct?: number;
          vt: string;
        };
        Update: {
          archived_at?: string;
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: number;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      meta: {
        Row: {
          created_at: string;
          is_partitioned: boolean;
          is_unlogged: boolean;
          queue_name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          is_partitioned: boolean;
          is_unlogged: boolean;
          queue_name: string;
        };
        Update: {
          created_at?: string;
          is_partitioned?: boolean;
          is_unlogged?: boolean;
          queue_name?: string;
        };
        Relationships: [];
      };
      q_playaos_admin_notification_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_admin_notification_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_analytics_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_analytics_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_bm_embed_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_bm_embed_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_bm_sync_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_bm_sync_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_email_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_email_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_discount_cleanup_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_discount_cleanup_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_orphan_cleanup_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_orphan_cleanup_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_refund_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_refund_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_replay_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_givebutter_replay_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_outbound_webhook_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_outbound_webhook_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_photo_export_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_photo_export_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_push_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_push_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_webhook_side_effects_dlq: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
      q_playaos_webhook_side_effects_queue: {
        Row: {
          enqueued_at: string;
          headers: Json | null;
          message: Json | null;
          msg_id: number;
          read_ct: number;
          vt: string;
        };
        ComputedFields: never;
        Insert: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt: string;
        };
        Update: {
          enqueued_at?: string;
          headers?: Json | null;
          message?: Json | null;
          msg_id?: never;
          read_ct?: number;
          vt?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      _belongs_to_pgmq: { Args: { table_name: string }; Returns: boolean };
      _ensure_pg_partman_installed: { Args: Record<PropertyKey, never>; Returns: undefined };
      _extension_exists: { Args: { extension_name: string }; Returns: boolean };
      _get_partition_col: { Args: { partition_interval: string }; Returns: string };
      _get_pg_partman_major_version: { Args: Record<PropertyKey, never>; Returns: number };
      _get_pg_partman_schema: { Args: Record<PropertyKey, never>; Returns: string };
      archive:
        | { Args: { msg_id: number; queue_name: string }; Returns: boolean }
        | { Args: { msg_ids: number[]; queue_name: string }; Returns: number[] };
      convert_archive_partitioned: {
        Args: {
          leading_partition?: number;
          partition_interval?: string;
          retention_interval?: string;
          table_name: string;
        };
        Returns: undefined;
      };
      create: { Args: { queue_name: string }; Returns: undefined };
      create_non_partitioned: { Args: { queue_name: string }; Returns: undefined };
      create_partitioned: {
        Args: { partition_interval?: string; queue_name: string; retention_interval?: string };
        Returns: undefined;
      };
      create_unlogged: { Args: { queue_name: string }; Returns: undefined };
      delete:
        | { Args: { msg_id: number; queue_name: string }; Returns: boolean }
        | { Args: { msg_ids: number[]; queue_name: string }; Returns: number[] };
      detach_archive: { Args: { queue_name: string }; Returns: undefined };
      drop_queue:
        | { Args: { queue_name: string }; Returns: boolean }
        | { Args: { partitioned: boolean; queue_name: string }; Returns: boolean };
      format_table_name: { Args: { prefix: string; queue_name: string }; Returns: string };
      list_queues: {
        Args: Record<PropertyKey, never>;
        Returns: Database["pgmq"]["CompositeTypes"]["queue_record"][];
        SetofOptions: {
          from: "*";
          to: "queue_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      metrics: {
        Args: { queue_name: string };
        Returns: Database["pgmq"]["CompositeTypes"]["metrics_result"];
        SetofOptions: {
          from: "*";
          to: "metrics_result";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      metrics_all: {
        Args: Record<PropertyKey, never>;
        Returns: Database["pgmq"]["CompositeTypes"]["metrics_result"][];
        SetofOptions: {
          from: "*";
          to: "metrics_result";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      pop: {
        Args: { queue_name: string };
        Returns: Database["pgmq"]["CompositeTypes"]["message_record"][];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      purge_queue: { Args: { queue_name: string }; Returns: number };
      read: {
        Args: { conditional?: Json; qty: number; queue_name: string; vt: number };
        Returns: Database["pgmq"]["CompositeTypes"]["message_record"][];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      read_with_poll: {
        Args: {
          conditional?: Json;
          max_poll_seconds?: number;
          poll_interval_ms?: number;
          qty: number;
          queue_name: string;
          vt: number;
        };
        Returns: Database["pgmq"]["CompositeTypes"]["message_record"][];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      send:
        | { Args: { msg: Json; queue_name: string }; Returns: number[] }
        | { Args: { delay: number; msg: Json; queue_name: string }; Returns: number[] }
        | { Args: { delay: string; msg: Json; queue_name: string }; Returns: number[] }
        | { Args: { headers: Json; msg: Json; queue_name: string }; Returns: number[] }
        | { Args: { delay: number; headers: Json; msg: Json; queue_name: string }; Returns: number[] }
        | { Args: { delay: string; headers: Json; msg: Json; queue_name: string }; Returns: number[] };
      send_batch:
        | { Args: { msgs: Json[]; queue_name: string }; Returns: number[] }
        | { Args: { delay: number; msgs: Json[]; queue_name: string }; Returns: number[] }
        | { Args: { delay: string; msgs: Json[]; queue_name: string }; Returns: number[] }
        | { Args: { headers: Json[]; msgs: Json[]; queue_name: string }; Returns: number[] }
        | { Args: { delay: number; headers: Json[]; msgs: Json[]; queue_name: string }; Returns: number[] }
        | { Args: { delay: string; headers: Json[]; msgs: Json[]; queue_name: string }; Returns: number[] };
      set_vt: {
        Args: { msg_id: number; queue_name: string; vt: number };
        Returns: Database["pgmq"]["CompositeTypes"]["message_record"][];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      validate_queue_name: { Args: { queue_name: string }; Returns: undefined };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      message_record: {
        msg_id: number | null;
        read_ct: number | null;
        enqueued_at: string | null;
        vt: string | null;
        message: Json | null;
        headers: Json | null;
      };
      metrics_result: {
        queue_name: string | null;
        queue_length: number | null;
        newest_msg_age_sec: number | null;
        oldest_msg_age_sec: number | null;
        total_messages: number | null;
        scrape_time: string | null;
        queue_visible_length: number | null;
      };
      queue_record: {
        queue_name: string | null;
        is_partitioned: boolean | null;
        is_unlogged: boolean | null;
        created_at: string | null;
      };
    };
  };
  public: {
    Tables: {
      account_deletions: {
        Row: {
          completed_at: string | null;
          created_at: string;
          profile_ids: string[];
          status: string;
          supabase_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          profile_ids?: string[];
          status?: string;
          supabase_user_id: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          profile_ids?: string[];
          status?: string;
          supabase_user_id?: string;
        };
        Relationships: [];
      };
      account_merge_logs: {
        Row: {
          details: Json | null;
          id: string;
          merged_at: string;
          merged_auth_provider: string | null;
          merged_by: string | null;
          merged_profile_email: string | null;
          org_id: string;
          primary_profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          details?: Json | null;
          id?: string;
          merged_at?: string;
          merged_auth_provider?: string | null;
          merged_by?: string | null;
          merged_profile_email?: string | null;
          org_id: string;
          primary_profile_id: string;
        };
        Update: {
          details?: Json | null;
          id?: string;
          merged_at?: string;
          merged_auth_provider?: string | null;
          merged_by?: string | null;
          merged_profile_email?: string | null;
          org_id?: string;
          primary_profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_merged_by_fkey";
            columns: ["merged_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "account_merge_logs_primary_profile_id_fkey";
            columns: ["primary_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      add_ons: {
        Row: {
          amount: number | null;
          counts_for_tier_eligibility: boolean;
          created_at: string;
          description: string | null;
          display_name: string;
          external_ref: string | null;
          id: string;
          is_active: boolean;
          name: string;
          org_id: string;
          purchase_method: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          counts_for_tier_eligibility?: boolean;
          created_at?: string;
          description?: string | null;
          display_name: string;
          external_ref?: string | null;
          id?: string;
          is_active?: boolean;
          name: string;
          org_id: string;
          purchase_method: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          amount?: number | null;
          counts_for_tier_eligibility?: boolean;
          created_at?: string;
          description?: string | null;
          display_name?: string;
          external_ref?: string | null;
          id?: string;
          is_active?: boolean;
          name?: string;
          org_id?: string;
          purchase_method?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "add_ons_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_google_tokens: {
        Row: {
          access_token: string;
          created_at: string;
          credentials_vault_id: string | null;
          granted_scopes: string[];
          id: string;
          org_id: string;
          refresh_token: string;
          token_expires_at: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          access_token: string;
          created_at?: string;
          credentials_vault_id?: string | null;
          granted_scopes?: string[];
          id?: string;
          org_id: string;
          refresh_token: string;
          token_expires_at: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          access_token?: string;
          created_at?: string;
          credentials_vault_id?: string | null;
          granted_scopes?: string[];
          id?: string;
          org_id?: string;
          refresh_token?: string;
          token_expires_at?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_google_tokens_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_team_members: {
        Row: {
          created_at: string | null;
          id: string;
          org_id: string;
          role: string | null;
          team_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          org_id: string;
          role?: string | null;
          team_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          org_id?: string;
          role?: string | null;
          team_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_team_members_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_team_members_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "admin_teams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "admin_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      admin_teams: {
        Row: {
          created_at: string | null;
          description: string | null;
          id: string;
          name: string;
          org_id: string;
          responsibilities: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name: string;
          org_id: string;
          responsibilities?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          responsibilities?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "admin_teams_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      api_keys: {
        Row: {
          created_at: string;
          created_by_user_id: string | null;
          expires_at: string | null;
          id: string;
          key_hash: string;
          last_used_at: string | null;
          name: string;
          org_id: string;
          revoked_at: string | null;
          scopes: string[];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by_user_id?: string | null;
          expires_at?: string | null;
          id?: string;
          key_hash: string;
          last_used_at?: string | null;
          name: string;
          org_id: string;
          revoked_at?: string | null;
          scopes?: string[];
        };
        Update: {
          created_at?: string;
          created_by_user_id?: string | null;
          expires_at?: string | null;
          id?: string;
          key_hash?: string;
          last_used_at?: string | null;
          name?: string;
          org_id?: string;
          revoked_at?: string | null;
          scopes?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "api_keys_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      app_config: {
        Row: {
          camp_google_calendar_id: string | null;
          camp_google_calendar_name: string | null;
          id: string;
          org_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          camp_google_calendar_id?: string | null;
          camp_google_calendar_name?: string | null;
          id?: string;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          camp_google_calendar_id?: string | null;
          camp_google_calendar_name?: string | null;
          id?: string;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "app_config_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      application_audit_logs: {
        Row: {
          action: string;
          actor_user_id: string | null;
          application_id: string;
          created_at: string | null;
          details: Json | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_user_id?: string | null;
          application_id: string;
          created_at?: string | null;
          details?: Json | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_user_id?: string | null;
          application_id?: string;
          created_at?: string | null;
          details?: Json | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_audit_logs_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_audit_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      application_messages: {
        Row: {
          application_id: string;
          body: string;
          created_at: string | null;
          direction: string;
          from_email: string;
          id: string;
          org_id: string;
          resend_id: string | null;
          sender_user_id: string | null;
          sent_at: string | null;
          subject: string;
          to_email: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          body: string;
          created_at?: string | null;
          direction: string;
          from_email: string;
          id?: string;
          org_id: string;
          resend_id?: string | null;
          sender_user_id?: string | null;
          sent_at?: string | null;
          subject: string;
          to_email: string;
        };
        Update: {
          application_id?: string;
          body?: string;
          created_at?: string | null;
          direction?: string;
          from_email?: string;
          id?: string;
          org_id?: string;
          resend_id?: string | null;
          sender_user_id?: string | null;
          sent_at?: string | null;
          subject?: string;
          to_email?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_messages_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_messages_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      application_notes: {
        Row: {
          application_id: string;
          author_id: string;
          author_name: string | null;
          body: string;
          created_at: string;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          author_id: string;
          author_name?: string | null;
          body: string;
          created_at?: string;
          id?: string;
          org_id: string;
        };
        Update: {
          application_id?: string;
          author_id?: string;
          author_name?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_notes_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_notes_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      application_scores: {
        Row: {
          admin_id: string;
          admin_name: string | null;
          application_id: string;
          id: string;
          org_id: string;
          updated_at: string;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          admin_id: string;
          admin_name?: string | null;
          application_id: string;
          id?: string;
          org_id: string;
          updated_at?: string;
          value: number;
        };
        Update: {
          admin_id?: string;
          admin_name?: string | null;
          application_id?: string;
          id?: string;
          org_id?: string;
          updated_at?: string;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "application_scores_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_scores_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      application_workflow_deliveries: {
        Row: {
          application_id: string;
          created_at: string;
          interviewer_id: string | null;
          operation_key: string;
          org_id: string;
          provider_message_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          created_at?: string;
          interviewer_id?: string | null;
          operation_key: string;
          org_id: string;
          provider_message_id?: string | null;
          status: string;
          updated_at?: string;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          interviewer_id?: string | null;
          operation_key?: string;
          org_id?: string;
          provider_message_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_workflow_deliveries_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      applications: {
        Row: {
          acknowledged_expectations: boolean | null;
          agrees_to_principles: boolean | null;
          assigned_interviewer_id: string | null;
          build_arrival: string | null;
          build_availability: string | null;
          build_available: boolean | null;
          build_skills: string | null;
          burning_man_before: boolean | null;
          burning_man_experience: string | null;
          commitment_values: Json | null;
          created_at: string | null;
          custom_fields: Json | null;
          decision: string | null;
          decision_made_at: string | null;
          decision_made_by_user_id: string | null;
          draft_step: number | null;
          how_heard: string | null;
          id: string;
          interview_red_flags: Json | null;
          interview_scheduled_at: string | null;
          interviewed_at: string | null;
          interviewer_notes: Json | null;
          org_id: string;
          post_burn_availability: string | null;
          referred_by_user_id: string | null;
          rejection_reason: string | null;
          reviewed_at: string | null;
          reviewed_by_user_id: string | null;
          shelter_mates: string | null;
          shelter_type: string | null;
          socials: string | null;
          status: string | null;
          strike_available: boolean | null;
          strike_departure: string | null;
          strike_help: string | null;
          submitted_at: string | null;
          tags: string[];
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          updated_at: string | null;
          user_id: string;
          why_join: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_expectations?: boolean | null;
          agrees_to_principles?: boolean | null;
          assigned_interviewer_id?: string | null;
          build_arrival?: string | null;
          build_availability?: string | null;
          build_available?: boolean | null;
          build_skills?: string | null;
          burning_man_before?: boolean | null;
          burning_man_experience?: string | null;
          commitment_values?: Json | null;
          created_at?: string | null;
          custom_fields?: Json | null;
          decision?: string | null;
          decision_made_at?: string | null;
          decision_made_by_user_id?: string | null;
          draft_step?: number | null;
          how_heard?: string | null;
          id?: string;
          interview_red_flags?: Json | null;
          interview_scheduled_at?: string | null;
          interviewed_at?: string | null;
          interviewer_notes?: Json | null;
          org_id: string;
          post_burn_availability?: string | null;
          referred_by_user_id?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by_user_id?: string | null;
          shelter_mates?: string | null;
          shelter_type?: string | null;
          socials?: string | null;
          status?: string | null;
          strike_available?: boolean | null;
          strike_departure?: string | null;
          strike_help?: string | null;
          submitted_at?: string | null;
          tags?: string[];
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          updated_at?: string | null;
          user_id: string;
          why_join?: string | null;
          year: number;
        };
        Update: {
          acknowledged_expectations?: boolean | null;
          agrees_to_principles?: boolean | null;
          assigned_interviewer_id?: string | null;
          build_arrival?: string | null;
          build_availability?: string | null;
          build_available?: boolean | null;
          build_skills?: string | null;
          burning_man_before?: boolean | null;
          burning_man_experience?: string | null;
          commitment_values?: Json | null;
          created_at?: string | null;
          custom_fields?: Json | null;
          decision?: string | null;
          decision_made_at?: string | null;
          decision_made_by_user_id?: string | null;
          draft_step?: number | null;
          how_heard?: string | null;
          id?: string;
          interview_red_flags?: Json | null;
          interview_scheduled_at?: string | null;
          interviewed_at?: string | null;
          interviewer_notes?: Json | null;
          org_id?: string;
          post_burn_availability?: string | null;
          referred_by_user_id?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by_user_id?: string | null;
          shelter_mates?: string | null;
          shelter_type?: string | null;
          socials?: string | null;
          status?: string | null;
          strike_available?: boolean | null;
          strike_departure?: string | null;
          strike_help?: string | null;
          submitted_at?: string | null;
          tags?: string[];
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          updated_at?: string | null;
          user_id?: string;
          why_join?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_assigned_interviewer_id_fkey";
            columns: ["assigned_interviewer_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_decision_made_by_user_id_fkey";
            columns: ["decision_made_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_reviewed_by_user_id_fkey";
            columns: ["reviewed_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      availability_overrides: {
        Row: {
          created_at: string;
          end_time: string | null;
          id: string;
          interviewer_id: string;
          org_id: string;
          override_date: string;
          override_type: string;
          reason: string | null;
          start_time: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_time?: string | null;
          id?: string;
          interviewer_id: string;
          org_id: string;
          override_date: string;
          override_type: string;
          reason?: string | null;
          start_time?: string | null;
        };
        Update: {
          created_at?: string;
          end_time?: string | null;
          id?: string;
          interviewer_id?: string;
          org_id?: string;
          override_date?: string;
          override_type?: string;
          reason?: string | null;
          start_time?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "availability_overrides_interviewer_id_fkey";
            columns: ["interviewer_id"];
            isOneToOne: false;
            referencedRelation: "interviewers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "availability_overrides_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      bike_inventory: {
        Row: {
          bike_id: string;
          created_at: string | null;
          current_renter_id: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          owner_id: string | null;
          ownership_type: Database["public"]["Enums"]["bike_ownership"] | null;
          status: string;
          type_id: string;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          bike_id: string;
          created_at?: string | null;
          current_renter_id?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          owner_id?: string | null;
          ownership_type?: Database["public"]["Enums"]["bike_ownership"] | null;
          status?: string;
          type_id: string;
          updated_at?: string | null;
        };
        Update: {
          bike_id?: string;
          created_at?: string | null;
          current_renter_id?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          owner_id?: string | null;
          ownership_type?: Database["public"]["Enums"]["bike_ownership"] | null;
          status?: string;
          type_id?: string;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_current_renter_id_fkey";
            columns: ["current_renter_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_inventory_type_id_fkey";
            columns: ["type_id"];
            isOneToOne: false;
            referencedRelation: "bike_fleet_availability";
            referencedColumns: ["type_id"];
          },
          {
            foreignKeyName: "bike_inventory_type_id_fkey";
            columns: ["type_id"];
            isOneToOne: false;
            referencedRelation: "bike_types";
            referencedColumns: ["id"];
          },
        ];
      };
      bike_rental_consents: {
        Row: {
          agreement_checkboxes: NonNullable<Json>;
          bike_model: string;
          bike_type: string;
          created_at: string;
          dustjunkie_request_id: string | null;
          id: string;
          org_id: string;
          profile_id: string;
          waiver_text_hash: string;
          waiver_version: string;
        };
        ComputedFields: never;
        Insert: {
          agreement_checkboxes: NonNullable<Json>;
          bike_model: string;
          bike_type: string;
          created_at?: string;
          dustjunkie_request_id?: string | null;
          id?: string;
          org_id: string;
          profile_id: string;
          waiver_text_hash: string;
          waiver_version: string;
        };
        Update: {
          agreement_checkboxes?: NonNullable<Json>;
          bike_model?: string;
          bike_type?: string;
          created_at?: string;
          dustjunkie_request_id?: string | null;
          id?: string;
          org_id?: string;
          profile_id?: string;
          waiver_text_hash?: string;
          waiver_version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bike_rental_consents_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      bike_rentals: {
        Row: {
          bike_id: string | null;
          checked_out_at: string | null;
          checked_out_by: string | null;
          created_at: string | null;
          damage_notes: string | null;
          deposit_amount: number | null;
          deposit_paid: boolean | null;
          deposit_status: string | null;
          id: string;
          member_id: string;
          org_id: string;
          payment_transaction_id: string | null;
          returned_at: string | null;
          returned_to: string | null;
          status: string;
          type_id: string;
          updated_at: string | null;
          waiver_document_id: string | null;
          waiver_signed_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          bike_id?: string | null;
          checked_out_at?: string | null;
          checked_out_by?: string | null;
          created_at?: string | null;
          damage_notes?: string | null;
          deposit_amount?: number | null;
          deposit_paid?: boolean | null;
          deposit_status?: string | null;
          id?: string;
          member_id: string;
          org_id: string;
          payment_transaction_id?: string | null;
          returned_at?: string | null;
          returned_to?: string | null;
          status?: string;
          type_id: string;
          updated_at?: string | null;
          waiver_document_id?: string | null;
          waiver_signed_at?: string | null;
          year?: number;
        };
        Update: {
          bike_id?: string | null;
          checked_out_at?: string | null;
          checked_out_by?: string | null;
          created_at?: string | null;
          damage_notes?: string | null;
          deposit_amount?: number | null;
          deposit_paid?: boolean | null;
          deposit_status?: string | null;
          id?: string;
          member_id?: string;
          org_id?: string;
          payment_transaction_id?: string | null;
          returned_at?: string | null;
          returned_to?: string | null;
          status?: string;
          type_id?: string;
          updated_at?: string | null;
          waiver_document_id?: string | null;
          waiver_signed_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bike_rentals_bike_id_fkey";
            columns: ["bike_id"];
            isOneToOne: false;
            referencedRelation: "bike_inventory";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_bike_id_fkey";
            columns: ["bike_id"];
            isOneToOne: false;
            referencedRelation: "member_stored_bikes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_checked_out_by_fkey";
            columns: ["checked_out_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_returned_to_fkey";
            columns: ["returned_to"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "bike_rentals_type_id_fkey";
            columns: ["type_id"];
            isOneToOne: false;
            referencedRelation: "bike_fleet_availability";
            referencedColumns: ["type_id"];
          },
          {
            foreignKeyName: "bike_rentals_type_id_fkey";
            columns: ["type_id"];
            isOneToOne: false;
            referencedRelation: "bike_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bike_rentals_waiver_document_id_fkey";
            columns: ["waiver_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      bike_types: {
        Row: {
          created_at: string | null;
          daily_rate: number;
          deposit_amount: number;
          description: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          daily_rate?: number;
          deposit_amount?: number;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          org_id: string;
        };
        Update: {
          created_at?: string | null;
          daily_rate?: number;
          deposit_amount?: number;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bike_types_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_art: {
        Row: {
          artist: string | null;
          category: string | null;
          contact_email: string | null;
          created_at: string;
          description: string | null;
          donation_link: string | null;
          guided_tours: boolean;
          hometown: string | null;
          images: Json | null;
          location: Json | null;
          location_string: string | null;
          name: string;
          needs_volunteers: boolean;
          program: string | null;
          search_vector: unknown;
          self_guided_tour_map: boolean;
          synced_at: string;
          uid: string;
          updated_at: string;
          url: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          artist?: string | null;
          category?: string | null;
          contact_email?: string | null;
          created_at?: string;
          description?: string | null;
          donation_link?: string | null;
          guided_tours?: boolean;
          hometown?: string | null;
          images?: Json | null;
          location?: Json | null;
          location_string?: string | null;
          name: string;
          needs_volunteers?: boolean;
          program?: string | null;
          search_vector?: never;
          self_guided_tour_map?: boolean;
          synced_at?: string;
          uid: string;
          updated_at?: string;
          url?: string | null;
          year: number;
        };
        Update: {
          artist?: string | null;
          category?: string | null;
          contact_email?: string | null;
          created_at?: string;
          description?: string | null;
          donation_link?: string | null;
          guided_tours?: boolean;
          hometown?: string | null;
          images?: Json | null;
          location?: Json | null;
          location_string?: string | null;
          name?: string;
          needs_volunteers?: boolean;
          program?: string | null;
          search_vector?: never;
          self_guided_tour_map?: boolean;
          synced_at?: string;
          uid?: string;
          updated_at?: string;
          url?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      bm_camps: {
        Row: {
          accepting_campers: boolean;
          claimed_by_org_id: string | null;
          contact_email: string | null;
          created_at: string;
          description: string | null;
          hometown: string | null;
          images: Json | null;
          landmark: string | null;
          location: Json | null;
          location_string: string | null;
          name: string;
          search_vector: unknown;
          synced_at: string;
          uid: string;
          updated_at: string;
          url: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          accepting_campers?: boolean;
          claimed_by_org_id?: string | null;
          contact_email?: string | null;
          created_at?: string;
          description?: string | null;
          hometown?: string | null;
          images?: Json | null;
          landmark?: string | null;
          location?: Json | null;
          location_string?: string | null;
          name: string;
          search_vector?: never;
          synced_at?: string;
          uid: string;
          updated_at?: string;
          url?: string | null;
          year: number;
        };
        Update: {
          accepting_campers?: boolean;
          claimed_by_org_id?: string | null;
          contact_email?: string | null;
          created_at?: string;
          description?: string | null;
          hometown?: string | null;
          images?: Json | null;
          landmark?: string | null;
          location?: Json | null;
          location_string?: string | null;
          name?: string;
          search_vector?: never;
          synced_at?: string;
          uid?: string;
          updated_at?: string;
          url?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bm_camps_claimed_by_org_id_fkey";
            columns: ["claimed_by_org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_embedding_runs: {
        Row: {
          error: string | null;
          finished_at: string | null;
          id: string;
          resource: string;
          rows_embedded: number | null;
          started_at: string;
          status: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          resource: string;
          rows_embedded?: number | null;
          started_at?: string;
          status?: string;
          year: number;
        };
        Update: {
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          resource?: string;
          rows_embedded?: number | null;
          started_at?: string;
          status?: string;
          year?: number;
        };
        Relationships: [];
      };
      bm_embeddings: {
        Row: {
          content_hash: string;
          embedded_at: string;
          embedding: string;
          embedding_model: string;
          resource: string;
          uid: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          content_hash: string;
          embedded_at?: string;
          embedding: string;
          embedding_model: string;
          resource: string;
          uid: string;
          year: number;
        };
        Update: {
          content_hash?: string;
          embedded_at?: string;
          embedding?: string;
          embedding_model?: string;
          resource?: string;
          uid?: string;
          year?: number;
        };
        Relationships: [];
      };
      bm_events: {
        Row: {
          all_day: boolean;
          check_location: boolean;
          contact: string | null;
          created_at: string;
          description: string | null;
          event_id: number | null;
          event_type: Json | null;
          hosted_by_camp_uid: string | null;
          located_at_art_uid: string | null;
          occurrence_set: NonNullable<Json>;
          other_location: string | null;
          print_description: string | null;
          search_vector: unknown;
          slug: string | null;
          synced_at: string;
          title: string;
          uid: string;
          updated_at: string;
          url: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          all_day?: boolean;
          check_location?: boolean;
          contact?: string | null;
          created_at?: string;
          description?: string | null;
          event_id?: number | null;
          event_type?: Json | null;
          hosted_by_camp_uid?: string | null;
          located_at_art_uid?: string | null;
          occurrence_set?: NonNullable<Json>;
          other_location?: string | null;
          print_description?: string | null;
          search_vector?: never;
          slug?: string | null;
          synced_at?: string;
          title: string;
          uid: string;
          updated_at?: string;
          url?: string | null;
          year: number;
        };
        Update: {
          all_day?: boolean;
          check_location?: boolean;
          contact?: string | null;
          created_at?: string;
          description?: string | null;
          event_id?: number | null;
          event_type?: Json | null;
          hosted_by_camp_uid?: string | null;
          located_at_art_uid?: string | null;
          occurrence_set?: NonNullable<Json>;
          other_location?: string | null;
          print_description?: string | null;
          search_vector?: never;
          slug?: string | null;
          synced_at?: string;
          title?: string;
          uid?: string;
          updated_at?: string;
          url?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      bm_occurrences: {
        Row: {
          date: string;
          end_time: string;
          event_uid: string;
          start_time: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          date: string;
          end_time: string;
          event_uid: string;
          start_time: string;
          year: number;
        };
        Update: {
          date?: string;
          end_time?: string;
          event_uid?: string;
          start_time?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bm_occurrences_event_fk";
            columns: ["event_uid", "year"];
            isOneToOne: false;
            referencedRelation: "bm_events";
            referencedColumns: ["uid", "year"];
          },
        ];
      };
      bm_sync_runs: {
        Row: {
          error: string | null;
          finished_at: string | null;
          http_status: number | null;
          id: string;
          resource: string;
          rows_upserted: number | null;
          started_at: string;
          status: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          error?: string | null;
          finished_at?: string | null;
          http_status?: number | null;
          id?: string;
          resource: string;
          rows_upserted?: number | null;
          started_at?: string;
          status?: string;
          year: number;
        };
        Update: {
          error?: string | null;
          finished_at?: string | null;
          http_status?: number | null;
          id?: string;
          resource?: string;
          rows_upserted?: number | null;
          started_at?: string;
          status?: string;
          year?: number;
        };
        Relationships: [];
      };
      booking_links: {
        Row: {
          buffer_after_minutes: number;
          buffer_before_minutes: number;
          created_at: string;
          description: string | null;
          duration_minutes: number;
          id: string;
          is_active: boolean;
          max_days_ahead: number;
          min_notice_hours: number;
          org_id: string;
          slug: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          buffer_after_minutes?: number;
          buffer_before_minutes?: number;
          created_at?: string;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          is_active?: boolean;
          max_days_ahead?: number;
          min_notice_hours?: number;
          org_id: string;
          slug: string;
          title?: string;
          updated_at?: string;
        };
        Update: {
          buffer_after_minutes?: number;
          buffer_before_minutes?: number;
          created_at?: string;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          is_active?: boolean;
          max_days_ahead?: number;
          min_notice_hours?: number;
          org_id?: string;
          slug?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_links_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      budget_items: {
        Row: {
          actual_amount: number | null;
          category: Database["public"]["Enums"]["budget_category"];
          created_at: string | null;
          description: string;
          estimated_amount: number;
          id: string;
          notes: string | null;
          org_id: string;
          updated_at: string | null;
          vendor_id: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          actual_amount?: number | null;
          category?: Database["public"]["Enums"]["budget_category"];
          created_at?: string | null;
          description: string;
          estimated_amount?: number;
          id?: string;
          notes?: string | null;
          org_id: string;
          updated_at?: string | null;
          vendor_id?: string | null;
          year?: number;
        };
        Update: {
          actual_amount?: number | null;
          category?: Database["public"]["Enums"]["budget_category"];
          created_at?: string | null;
          description?: string;
          estimated_amount?: number;
          id?: string;
          notes?: string | null;
          org_id?: string;
          updated_at?: string | null;
          vendor_id?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "budget_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "budget_items_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendor_payment_summary";
            referencedColumns: ["vendor_id"];
          },
          {
            foreignKeyName: "budget_items_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      camp_keys: {
        Row: {
          allowed_embed_origins: string[] | null;
          created_at: string;
          id: string;
          key: string;
          name: string;
          org_id: string;
          revoked_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          allowed_embed_origins?: string[] | null;
          created_at?: string;
          id?: string;
          key: string;
          name?: string;
          org_id: string;
          revoked_at?: string | null;
        };
        Update: {
          allowed_embed_origins?: string[] | null;
          created_at?: string;
          id?: string;
          key?: string;
          name?: string;
          org_id?: string;
          revoked_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "camp_keys_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      camp_participation_details: {
        Row: {
          container_item_count: number | null;
          container_service: string | null;
          container_shipping_notes: string | null;
          created_at: string;
          event_id: string;
          is_build_crew: boolean | null;
          is_strike_crew: boolean | null;
          org_id: string;
          participation_id: string;
          ticket_confirmation_number: string | null;
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at: string;
          vehicle_pass_confirmation: string | null;
          vehicle_pass_status: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          container_item_count?: number | null;
          container_service?: string | null;
          container_shipping_notes?: string | null;
          created_at?: string;
          event_id: string;
          is_build_crew?: boolean | null;
          is_strike_crew?: boolean | null;
          org_id: string;
          participation_id: string;
          ticket_confirmation_number?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at?: string;
          vehicle_pass_confirmation?: string | null;
          vehicle_pass_status?: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental?: boolean | null;
        };
        Update: {
          container_item_count?: number | null;
          container_service?: string | null;
          container_shipping_notes?: string | null;
          created_at?: string;
          event_id?: string;
          is_build_crew?: boolean | null;
          is_strike_crew?: boolean | null;
          org_id?: string;
          participation_id?: string;
          ticket_confirmation_number?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at?: string;
          vehicle_pass_confirmation?: string | null;
          vehicle_pass_status?: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "camp_participation_details_participation_same_event_fkey";
            columns: ["org_id", "event_id", "participation_id"];
            isOneToOne: true;
            referencedRelation: "event_participations";
            referencedColumns: ["org_id", "event_id", "id"];
          },
        ];
      };
      camp_services: {
        Row: {
          created_at: string;
          description: string | null;
          has_inventory: boolean;
          has_planning: boolean;
          has_shifts: boolean;
          has_tasks: boolean;
          id: string;
          is_active: boolean;
          name: string;
          nav_label: string | null;
          org_id: string;
          slug: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          has_inventory?: boolean;
          has_planning?: boolean;
          has_shifts?: boolean;
          has_tasks?: boolean;
          id?: string;
          is_active?: boolean;
          name: string;
          nav_label?: string | null;
          org_id: string;
          slug: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          has_inventory?: boolean;
          has_planning?: boolean;
          has_shifts?: boolean;
          has_tasks?: boolean;
          id?: string;
          is_active?: boolean;
          name?: string;
          nav_label?: string | null;
          org_id?: string;
          slug?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "camp_services_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      camp_settings: {
        Row: {
          description: string | null;
          key: string;
          org_id: string;
          updated_at: string | null;
          updated_by: string | null;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          key: string;
          org_id: string;
          updated_at?: string | null;
          updated_by?: string | null;
          value: string;
        };
        Update: {
          description?: string | null;
          key?: string;
          org_id?: string;
          updated_at?: string | null;
          updated_by?: string | null;
          value?: string;
        };
        Relationships: [
          {
            foreignKeyName: "camp_settings_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      camp_years: {
        Row: {
          created_at: string | null;
          finalized_at: string | null;
          lessons_learned: string | null;
          org_id: string;
          rolled_from_year: number | null;
          started_at: string | null;
          status: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          finalized_at?: string | null;
          lessons_learned?: string | null;
          org_id: string;
          rolled_from_year?: number | null;
          started_at?: string | null;
          status?: string;
          year: number;
        };
        Update: {
          created_at?: string | null;
          finalized_at?: string | null;
          lessons_learned?: string | null;
          org_id?: string;
          rolled_from_year?: number | null;
          started_at?: string | null;
          status?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "camp_years_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "camp_years_rolled_from_year_fkey";
            columns: ["rolled_from_year", "org_id"];
            isOneToOne: false;
            referencedRelation: "camp_years";
            referencedColumns: ["year", "org_id"];
          },
        ];
      };
      checkin_log: {
        Row: {
          checked_in_at: string;
          checked_out_at: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          type: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          checked_in_at?: string;
          checked_out_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          type?: string | null;
          user_id: string;
        };
        Update: {
          checked_in_at?: string;
          checked_out_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          type?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "checkin_log_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "checkin_log_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      checklist_categories: {
        Row: {
          created_at: string | null;
          id: string;
          name: string;
          org_id: string;
          sort_order: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          name: string;
          org_id: string;
          sort_order?: number | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_categories_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_items: {
        Row: {
          category_id: string;
          created_at: string | null;
          first_timer_only: boolean | null;
          id: string;
          name: string;
          notes: string | null;
          org_id: string;
          priority: string | null;
          sort_order: number | null;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string | null;
          first_timer_only?: boolean | null;
          id?: string;
          name: string;
          notes?: string | null;
          org_id: string;
          priority?: string | null;
          sort_order?: number | null;
        };
        Update: {
          category_id?: string;
          created_at?: string | null;
          first_timer_only?: boolean | null;
          id?: string;
          name?: string;
          notes?: string | null;
          org_id?: string;
          priority?: string | null;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "checklist_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checklist_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      circuit_breaker_state: {
        Row: {
          domain: string;
          failure_count: number;
          half_open_at: string | null;
          last_failure_at: string | null;
          opened_at: string | null;
          state: string;
          success_count: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          domain: string;
          failure_count?: number;
          half_open_at?: string | null;
          last_failure_at?: string | null;
          opened_at?: string | null;
          state?: string;
          success_count?: number;
          updated_at?: string;
        };
        Update: {
          domain?: string;
          failure_count?: number;
          half_open_at?: string | null;
          last_failure_at?: string | null;
          opened_at?: string | null;
          state?: string;
          success_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      commitments: {
        Row: {
          created_at: string;
          data_type: string;
          default_value: Json | null;
          description: string | null;
          display_name: string;
          id: string;
          is_active: boolean;
          max_value: number | null;
          min_value: number | null;
          name: string;
          org_id: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data_type: string;
          default_value?: Json | null;
          description?: string | null;
          display_name: string;
          id?: string;
          is_active?: boolean;
          max_value?: number | null;
          min_value?: number | null;
          name: string;
          org_id: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          created_at?: string;
          data_type?: string;
          default_value?: Json | null;
          description?: string | null;
          display_name?: string;
          id?: string;
          is_active?: boolean;
          max_value?: number | null;
          min_value?: number | null;
          name?: string;
          org_id?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "commitments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      communities: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          slug: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      containers: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          notes: string | null;
          size: string | null;
          supabase_user_id: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          notes?: string | null;
          size?: string | null;
          supabase_user_id: string;
          type?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          notes?: string | null;
          size?: string | null;
          supabase_user_id?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "containers_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      device_tokens: {
        Row: {
          created_at: string;
          environment: string;
          id: string;
          is_active: boolean;
          org_id: string;
          platform: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          environment?: string;
          id?: string;
          is_active?: boolean;
          org_id: string;
          platform?: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          environment?: string;
          id?: string;
          is_active?: boolean;
          org_id?: string;
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "device_tokens_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      discount_codes: {
        Row: {
          applies_to: string[] | null;
          code: string;
          created_at: string | null;
          current_uses: number | null;
          description: string | null;
          discount_type: string;
          discount_value: number;
          givebutter_campaign_id: string | null;
          givebutter_discount_code_id: string | null;
          id: string;
          is_active: boolean | null;
          max_uses: number | null;
          org_id: string;
          updated_at: string | null;
          valid_from: string | null;
          valid_until: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          applies_to?: string[] | null;
          code: string;
          created_at?: string | null;
          current_uses?: number | null;
          description?: string | null;
          discount_type: string;
          discount_value: number;
          givebutter_campaign_id?: string | null;
          givebutter_discount_code_id?: string | null;
          id?: string;
          is_active?: boolean | null;
          max_uses?: number | null;
          org_id: string;
          updated_at?: string | null;
          valid_from?: string | null;
          valid_until?: string | null;
          year: number;
        };
        Update: {
          applies_to?: string[] | null;
          code?: string;
          created_at?: string | null;
          current_uses?: number | null;
          description?: string | null;
          discount_type?: string;
          discount_value?: number;
          givebutter_campaign_id?: string | null;
          givebutter_discount_code_id?: string | null;
          id?: string;
          is_active?: boolean | null;
          max_uses?: number | null;
          org_id?: string;
          updated_at?: string | null;
          valid_from?: string | null;
          valid_until?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "discount_codes_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      discounts_applied: {
        Row: {
          applied_at: string | null;
          applied_by: string | null;
          discount_code_id: string;
          id: string;
          org_id: string;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          applied_at?: string | null;
          applied_by?: string | null;
          discount_code_id: string;
          id?: string;
          org_id: string;
          user_id: string;
          year: number;
        };
        Update: {
          applied_at?: string | null;
          applied_by?: string | null;
          discount_code_id?: string;
          id?: string;
          org_id?: string;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_applied_by_fkey";
            columns: ["applied_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_discount_code_id_fkey";
            columns: ["discount_code_id"];
            isOneToOne: false;
            referencedRelation: "discount_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "discounts_applied_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      dismissed_duplicates: {
        Row: {
          dismissed_at: string;
          dismissed_by: string | null;
          id: string;
          org_id: string;
          profile_id_a: string;
          profile_id_b: string;
        };
        ComputedFields: never;
        Insert: {
          dismissed_at?: string;
          dismissed_by?: string | null;
          id?: string;
          org_id: string;
          profile_id_a: string;
          profile_id_b: string;
        };
        Update: {
          dismissed_at?: string;
          dismissed_by?: string | null;
          id?: string;
          org_id?: string;
          profile_id_a?: string;
          profile_id_b?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_dismissed_by_fkey";
            columns: ["dismissed_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dismissed_duplicates_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_reminders: {
        Row: {
          document_id: string;
          id: string;
          opened_at: string | null;
          org_id: string;
          reminder_type: string;
          sent_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          document_id: string;
          id?: string;
          opened_at?: string | null;
          org_id: string;
          reminder_type: string;
          sent_at?: string | null;
          user_id: string;
        };
        Update: {
          document_id?: string;
          id?: string;
          opened_at?: string | null;
          org_id?: string;
          reminder_type?: string;
          sent_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_reminders_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_reminders_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_reminders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      document_signatures: {
        Row: {
          application_id: string | null;
          documenso_document_id: string | null;
          document_id: string;
          id: string;
          ip_address: string | null;
          org_id: string;
          signature_image_path: string | null;
          signature_type: string;
          signed_at: string | null;
          signed_content: Json | null;
          signed_pdf_path: string | null;
          signer_name: string | null;
          user_agent: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id?: string | null;
          documenso_document_id?: string | null;
          document_id: string;
          id?: string;
          ip_address?: string | null;
          org_id: string;
          signature_image_path?: string | null;
          signature_type?: string;
          signed_at?: string | null;
          signed_content?: Json | null;
          signed_pdf_path?: string | null;
          signer_name?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Update: {
          application_id?: string | null;
          documenso_document_id?: string | null;
          document_id?: string;
          id?: string;
          ip_address?: string | null;
          org_id?: string;
          signature_image_path?: string | null;
          signature_type?: string;
          signed_at?: string | null;
          signed_content?: Json | null;
          signed_pdf_path?: string | null;
          signer_name?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "document_signatures_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_signatures_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_signatures_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "document_signatures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      documents: {
        Row: {
          content: Json | null;
          created_at: string | null;
          deadline: string | null;
          description: string | null;
          documenso_template_id: string | null;
          document_type: string;
          external_url: string | null;
          file_path: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          org_id: string;
          published_at: string | null;
          requires_esignature: boolean | null;
          source: string;
          updated_at: string | null;
          version: number;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          content?: Json | null;
          created_at?: string | null;
          deadline?: string | null;
          description?: string | null;
          documenso_template_id?: string | null;
          document_type: string;
          external_url?: string | null;
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          org_id: string;
          published_at?: string | null;
          requires_esignature?: boolean | null;
          source?: string;
          updated_at?: string | null;
          version?: number;
          year: number;
        };
        Update: {
          content?: Json | null;
          created_at?: string | null;
          deadline?: string | null;
          description?: string | null;
          documenso_template_id?: string | null;
          document_type?: string;
          external_url?: string | null;
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          org_id?: string;
          published_at?: string | null;
          requires_esignature?: boolean | null;
          source?: string;
          updated_at?: string | null;
          version?: number;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "documents_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      dues_collections: {
        Row: {
          camp_year: number;
          created_at: string | null;
          crowded_collection_id: string | null;
          id: string;
          org_id: string;
          status: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          camp_year: number;
          created_at?: string | null;
          crowded_collection_id?: string | null;
          id?: string;
          org_id: string;
          status?: string;
          title: string;
        };
        Update: {
          camp_year?: number;
          created_at?: string | null;
          crowded_collection_id?: string | null;
          id?: string;
          org_id?: string;
          status?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dues_collections_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      dues_payments: {
        Row: {
          category: string | null;
          created_at: string | null;
          description: string;
          discount: number | null;
          dues_type: Database["public"]["Enums"]["dues_type"] | null;
          fee_tier_id: string | null;
          givebutter_ticket_id: string | null;
          id: string;
          item_type: string | null;
          org_id: string;
          paid_by_user_id: string | null;
          payment_id: string;
          price: number;
          quantity: number | null;
          refunded: boolean | null;
          total: number;
          user_id: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string | null;
          description: string;
          discount?: number | null;
          dues_type?: Database["public"]["Enums"]["dues_type"] | null;
          fee_tier_id?: string | null;
          givebutter_ticket_id?: string | null;
          id?: string;
          item_type?: string | null;
          org_id: string;
          paid_by_user_id?: string | null;
          payment_id: string;
          price: number;
          quantity?: number | null;
          refunded?: boolean | null;
          total: number;
          user_id?: string | null;
          year?: number | null;
        };
        Update: {
          category?: string | null;
          created_at?: string | null;
          description?: string;
          discount?: number | null;
          dues_type?: Database["public"]["Enums"]["dues_type"] | null;
          fee_tier_id?: string | null;
          givebutter_ticket_id?: string | null;
          id?: string;
          item_type?: string | null;
          org_id?: string;
          paid_by_user_id?: string | null;
          payment_id?: string;
          price?: number;
          quantity?: number | null;
          refunded?: boolean | null;
          total?: number;
          user_id?: string | null;
          year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "dues_payments_fee_tier_id_fkey";
            columns: ["fee_tier_id"];
            isOneToOne: false;
            referencedRelation: "fee_tiers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_paid_by_user_id_fkey";
            columns: ["paid_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "dues_payments_user_id_profiles_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
        ];
      };
      email_broadcast_recipients: {
        Row: {
          bounced_at: string | null;
          broadcast_id: string;
          clicked_at: string | null;
          delivered_at: string | null;
          email: string;
          error: string | null;
          id: string;
          opened_at: string | null;
          org_id: string;
          prepared_at: string | null;
          sent_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          bounced_at?: string | null;
          broadcast_id: string;
          clicked_at?: string | null;
          delivered_at?: string | null;
          email: string;
          error?: string | null;
          id?: string;
          opened_at?: string | null;
          org_id: string;
          prepared_at?: string | null;
          sent_at?: string | null;
          user_id: string;
        };
        Update: {
          bounced_at?: string | null;
          broadcast_id?: string;
          clicked_at?: string | null;
          delivered_at?: string | null;
          email?: string;
          error?: string | null;
          id?: string;
          opened_at?: string | null;
          org_id?: string;
          prepared_at?: string | null;
          sent_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_broadcast_recipients_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "email_broadcast_stats";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "email_broadcasts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcast_recipients_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      email_broadcasts: {
        Row: {
          body: string;
          body_html: string | null;
          created_at: string | null;
          filter_criteria: Json | null;
          filters: Json | null;
          id: string;
          org_id: string;
          preparation_data: Json | null;
          preparation_error: string | null;
          preparation_status: string | null;
          recipient_count: number | null;
          sent_at: string | null;
          sent_by: string | null;
          subject: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          body_html?: string | null;
          created_at?: string | null;
          filter_criteria?: Json | null;
          filters?: Json | null;
          id?: string;
          org_id: string;
          preparation_data?: Json | null;
          preparation_error?: string | null;
          preparation_status?: string | null;
          recipient_count?: number | null;
          sent_at?: string | null;
          sent_by?: string | null;
          subject: string;
          year: number;
        };
        Update: {
          body?: string;
          body_html?: string | null;
          created_at?: string | null;
          filter_criteria?: Json | null;
          filters?: Json | null;
          id?: string;
          org_id?: string;
          preparation_data?: Json | null;
          preparation_error?: string | null;
          preparation_status?: string | null;
          recipient_count?: number | null;
          sent_at?: string | null;
          sent_by?: string | null;
          subject?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "email_broadcasts_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_broadcasts_sent_by_fkey";
            columns: ["sent_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      email_logs: {
        Row: {
          bounce_type: string | null;
          bounced_at: string | null;
          broadcast_id: string | null;
          clicked_at: string | null;
          complained_at: string | null;
          created_at: string;
          delivered_at: string | null;
          email_type: string;
          error: string | null;
          id: string;
          opened_at: string | null;
          org_id: string;
          provider_message_id: string | null;
          recipient_email: string | null;
          retry_count: number;
          sent_at: string | null;
          ses_message_id: string | null;
          status: string;
          subject: string;
          template_id: string | null;
          template_variables: Json | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          bounce_type?: string | null;
          bounced_at?: string | null;
          broadcast_id?: string | null;
          clicked_at?: string | null;
          complained_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
          email_type: string;
          error?: string | null;
          id?: string;
          opened_at?: string | null;
          org_id: string;
          provider_message_id?: string | null;
          recipient_email?: string | null;
          retry_count?: number;
          sent_at?: string | null;
          ses_message_id?: string | null;
          status?: string;
          subject: string;
          template_id?: string | null;
          template_variables?: Json | null;
          user_id?: string | null;
        };
        Update: {
          bounce_type?: string | null;
          bounced_at?: string | null;
          broadcast_id?: string | null;
          clicked_at?: string | null;
          complained_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
          email_type?: string;
          error?: string | null;
          id?: string;
          opened_at?: string | null;
          org_id?: string;
          provider_message_id?: string | null;
          recipient_email?: string | null;
          retry_count?: number;
          sent_at?: string | null;
          ses_message_id?: string | null;
          status?: string;
          subject?: string;
          template_id?: string | null;
          template_variables?: Json | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "email_logs_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "email_broadcast_stats";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_logs_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "email_broadcasts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      email_retries: {
        Row: {
          claim_token: string | null;
          created_at: string;
          email_log_id: string | null;
          email_type: string | null;
          failure_class: Database["public"]["Enums"]["email_failure_class"] | null;
          html: string | null;
          id: string;
          last_smtp_code: number | null;
          last_smtp_message: string | null;
          next_retry_at: string | null;
          org_id: string;
          recipient_address: string;
          retry_count: number;
          status: Database["public"]["Enums"]["email_retry_status"];
          subject: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          claim_token?: string | null;
          created_at?: string;
          email_log_id?: string | null;
          email_type?: string | null;
          failure_class?: Database["public"]["Enums"]["email_failure_class"] | null;
          html?: string | null;
          id?: string;
          last_smtp_code?: number | null;
          last_smtp_message?: string | null;
          next_retry_at?: string | null;
          org_id: string;
          recipient_address: string;
          retry_count?: number;
          status?: Database["public"]["Enums"]["email_retry_status"];
          subject?: string | null;
          updated_at?: string;
        };
        Update: {
          claim_token?: string | null;
          created_at?: string;
          email_log_id?: string | null;
          email_type?: string | null;
          failure_class?: Database["public"]["Enums"]["email_failure_class"] | null;
          html?: string | null;
          id?: string;
          last_smtp_code?: number | null;
          last_smtp_message?: string | null;
          next_retry_at?: string | null;
          org_id?: string;
          recipient_address?: string;
          retry_count?: number;
          status?: Database["public"]["Enums"]["email_retry_status"];
          subject?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_retries_email_log_id_fkey";
            columns: ["email_log_id"];
            isOneToOne: false;
            referencedRelation: "email_logs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_retries_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      email_templates: {
        Row: {
          body_rich: NonNullable<Json>;
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          org_id: string;
          subject: string;
          template_key: string;
          updated_at: string | null;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          body_rich: NonNullable<Json>;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          org_id: string;
          subject: string;
          template_key: string;
          updated_at?: string | null;
          updated_by?: string | null;
        };
        Update: {
          body_rich?: NonNullable<Json>;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          org_id?: string;
          subject?: string;
          template_key?: string;
          updated_at?: string | null;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "email_templates_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_templates_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      event_participation_roles: {
        Row: {
          created_at: string;
          event_id: string;
          org_id: string;
          participation_id: string;
          role: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_id: string;
          org_id: string;
          participation_id: string;
          role: string;
        };
        Update: {
          created_at?: string;
          event_id?: string;
          org_id?: string;
          participation_id?: string;
          role?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_participation_roles_participation_same_event_fkey";
            columns: ["org_id", "event_id", "participation_id"];
            isOneToOne: false;
            referencedRelation: "event_participations";
            referencedColumns: ["org_id", "event_id", "id"];
          },
        ];
      };
      event_participations: {
        Row: {
          arrival_date: string | null;
          attendance_response: string | null;
          created_at: string;
          decided_at: string | null;
          departure_date: string | null;
          dietary_restrictions: string[] | null;
          event_id: string;
          id: string;
          org_id: string;
          profile_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          arrival_date?: string | null;
          attendance_response?: string | null;
          created_at?: string;
          decided_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          event_id: string;
          id?: string;
          org_id: string;
          profile_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          arrival_date?: string | null;
          attendance_response?: string | null;
          created_at?: string;
          decided_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          event_id?: string;
          id?: string;
          org_id?: string;
          profile_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_participations_event_same_org_fkey";
            columns: ["org_id", "event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "event_participations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_participations_profile_same_org_fkey";
            columns: ["org_id", "profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      event_phases: {
        Row: {
          created_at: string;
          end_date: string;
          event_id: string;
          id: string;
          key: string;
          label: string;
          org_id: string;
          start_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_date: string;
          event_id: string;
          id?: string;
          key: string;
          label: string;
          org_id: string;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          end_date?: string;
          event_id?: string;
          id?: string;
          key?: string;
          label?: string;
          org_id?: string;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_phases_event_same_org_fkey";
            columns: ["org_id", "event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      events: {
        Row: {
          archived_at: string | null;
          capacity: number | null;
          created_at: string;
          description: string | null;
          end_date: string | null;
          feature_overrides: NonNullable<Json>;
          id: string;
          location: string | null;
          name: string;
          org_id: string;
          preset: string | null;
          published_at: string | null;
          reference_id: string | null;
          reference_source: string | null;
          registration_closes_at: string | null;
          registration_mode: string;
          registration_opens_at: string | null;
          slug: string;
          source_event_id: string | null;
          start_date: string | null;
          status: string;
          timezone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          capacity?: number | null;
          created_at?: string;
          description?: string | null;
          end_date?: string | null;
          feature_overrides?: NonNullable<Json>;
          id?: string;
          location?: string | null;
          name: string;
          org_id: string;
          preset?: string | null;
          published_at?: string | null;
          reference_id?: string | null;
          reference_source?: string | null;
          registration_closes_at?: string | null;
          registration_mode?: string;
          registration_opens_at?: string | null;
          slug: string;
          source_event_id?: string | null;
          start_date?: string | null;
          status?: string;
          timezone?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          capacity?: number | null;
          created_at?: string;
          description?: string | null;
          end_date?: string | null;
          feature_overrides?: NonNullable<Json>;
          id?: string;
          location?: string | null;
          name?: string;
          org_id?: string;
          preset?: string | null;
          published_at?: string | null;
          reference_id?: string | null;
          reference_source?: string | null;
          registration_closes_at?: string | null;
          registration_mode?: string;
          registration_opens_at?: string | null;
          slug?: string;
          source_event_id?: string | null;
          start_date?: string | null;
          status?: string;
          timezone?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "events_source_event_same_org_fkey";
            columns: ["org_id", "source_event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      exchange_codes: {
        Row: {
          client_id: string;
          code: string;
          code_challenge: string;
          created_at: string;
          expires_at: string;
          org_id: string;
          profile_id: string;
          redeemed_at: string | null;
          return_to: string;
        };
        ComputedFields: never;
        Insert: {
          client_id: string;
          code: string;
          code_challenge: string;
          created_at?: string;
          expires_at: string;
          org_id: string;
          profile_id: string;
          redeemed_at?: string | null;
          return_to: string;
        };
        Update: {
          client_id?: string;
          code?: string;
          code_challenge?: string;
          created_at?: string;
          expires_at?: string;
          org_id?: string;
          profile_id?: string;
          redeemed_at?: string | null;
          return_to?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exchange_codes_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "oauth_clients";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "exchange_codes_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "exchange_codes_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      fee_assignments: {
        Row: {
          assigned_at: string | null;
          assigned_by: string | null;
          fee_tier_id: string;
          fee_type: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          fee_tier_id: string;
          fee_type?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          user_id: string;
          year: number;
        };
        Update: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          fee_tier_id?: string;
          fee_type?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_fee_tier_id_fkey";
            columns: ["fee_tier_id"];
            isOneToOne: false;
            referencedRelation: "fee_tiers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "fee_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      fee_tiers: {
        Row: {
          amount: number;
          created_at: string | null;
          description: string | null;
          display_name: string;
          eligibility_rules: NonNullable<Json>;
          guideline: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          org_id: string;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string | null;
          description?: string | null;
          display_name: string;
          eligibility_rules?: NonNullable<Json>;
          guideline?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          org_id: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          description?: string | null;
          display_name?: string;
          eligibility_rules?: NonNullable<Json>;
          guideline?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          org_id?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fee_tiers_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      givebutter_integrations: {
        Row: {
          api_key: string;
          created_at: string;
          credentials_vault_id: string | null;
          id: string;
          is_active: boolean;
          org_id: string;
          updated_at: string;
          webhook_id: string | null;
          webhook_secret: string;
          widget_account_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          api_key: string;
          created_at?: string;
          credentials_vault_id?: string | null;
          id?: string;
          is_active?: boolean;
          org_id: string;
          updated_at?: string;
          webhook_id?: string | null;
          webhook_secret: string;
          widget_account_id?: string | null;
        };
        Update: {
          api_key?: string;
          created_at?: string;
          credentials_vault_id?: string | null;
          id?: string;
          is_active?: boolean;
          org_id?: string;
          updated_at?: string;
          webhook_id?: string | null;
          webhook_secret?: string;
          widget_account_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "givebutter_integrations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      givebutter_tier_mappings: {
        Row: {
          campaign_id: string;
          created_at: string;
          fee_tier_id: string;
          id: string;
          item_id: string | null;
          org_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          fee_tier_id: string;
          id?: string;
          item_id?: string | null;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          fee_tier_id?: string;
          id?: string;
          item_id?: string | null;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "givebutter_tier_mappings_fee_tier_id_fkey";
            columns: ["fee_tier_id"];
            isOneToOne: false;
            referencedRelation: "fee_tiers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "givebutter_tier_mappings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      givebutter_webhook_activities: {
        Row: {
          activity_id: string;
          event_type: string;
          id: string;
          org_id: string;
          processed_at: string | null;
          received_at: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          activity_id: string;
          event_type: string;
          id?: string;
          org_id: string;
          processed_at?: string | null;
          received_at?: string;
          status?: string;
        };
        Update: {
          activity_id?: string;
          event_type?: string;
          id?: string;
          org_id?: string;
          processed_at?: string | null;
          received_at?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "givebutter_webhook_activities_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      givebutter_webhook_activity_cursors: {
        Row: {
          next_page: number;
          org_id: string;
          updated_at: string;
          webhook_id: string;
        };
        ComputedFields: never;
        Insert: {
          next_page?: number;
          org_id: string;
          updated_at?: string;
          webhook_id?: string;
        };
        Update: {
          next_page?: number;
          org_id?: string;
          updated_at?: string;
          webhook_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "givebutter_webhook_activity_cursors_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      givebutter_widgets: {
        Row: {
          category: string;
          created_at: string;
          id: string;
          is_active: boolean;
          label: string | null;
          org_id: string;
          tier_key: string;
          updated_at: string;
          widget_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          label?: string | null;
          org_id: string;
          tier_key?: string;
          updated_at?: string;
          widget_id: string;
          year?: number;
        };
        Update: {
          category?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          label?: string | null;
          org_id?: string;
          tier_key?: string;
          updated_at?: string;
          widget_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "givebutter_widgets_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      global_accounts: {
        Row: {
          created_at: string;
          email: string | null;
          first_name: string | null;
          id: string;
          last_name: string | null;
          preferred_shelter: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          id: string;
          last_name?: string | null;
          preferred_shelter?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          id?: string;
          last_name?: string | null;
          preferred_shelter?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      important_dates: {
        Row: {
          category: string | null;
          created_at: string | null;
          date: string;
          description: string | null;
          end_date: string | null;
          id: string;
          is_system: boolean | null;
          is_visible: boolean | null;
          notify_days_before: number[] | null;
          org_id: string;
          slug: string | null;
          title: string;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string | null;
          date: string;
          description?: string | null;
          end_date?: string | null;
          id?: string;
          is_system?: boolean | null;
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          org_id: string;
          slug?: string | null;
          title: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          category?: string | null;
          created_at?: string | null;
          date?: string;
          description?: string | null;
          end_date?: string | null;
          id?: string;
          is_system?: boolean | null;
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          org_id?: string;
          slug?: string | null;
          title?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "important_dates_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      interview_booking_tokens: {
        Row: {
          application_id: string;
          booking_link_id: string;
          created_at: string | null;
          expires_at: string | null;
          id: string;
          org_id: string;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          booking_link_id: string;
          created_at?: string | null;
          expires_at?: string | null;
          id?: string;
          org_id: string;
          token: string;
        };
        Update: {
          application_id?: string;
          booking_link_id?: string;
          created_at?: string | null;
          expires_at?: string | null;
          id?: string;
          org_id?: string;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interview_booking_tokens_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interview_booking_tokens_booking_link_id_fkey";
            columns: ["booking_link_id"];
            isOneToOne: false;
            referencedRelation: "booking_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interview_booking_tokens_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      interview_bookings: {
        Row: {
          application_id: string;
          booking_link_id: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          candidate_email: string;
          candidate_name: string;
          candidate_timezone: string;
          created_at: string;
          ends_at: string;
          google_event_id: string | null;
          id: string;
          interviewer_id: string;
          org_id: string;
          starts_at: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          booking_link_id: string;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          candidate_email: string;
          candidate_name: string;
          candidate_timezone: string;
          created_at?: string;
          ends_at: string;
          google_event_id?: string | null;
          id?: string;
          interviewer_id: string;
          org_id: string;
          starts_at: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          application_id?: string;
          booking_link_id?: string;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          candidate_email?: string;
          candidate_name?: string;
          candidate_timezone?: string;
          created_at?: string;
          ends_at?: string;
          google_event_id?: string | null;
          id?: string;
          interviewer_id?: string;
          org_id?: string;
          starts_at?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interview_bookings_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interview_bookings_booking_link_id_fkey";
            columns: ["booking_link_id"];
            isOneToOne: false;
            referencedRelation: "booking_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interview_bookings_interviewer_id_fkey";
            columns: ["interviewer_id"];
            isOneToOne: false;
            referencedRelation: "interviewers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interview_bookings_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      interviewer_availability: {
        Row: {
          created_at: string;
          day_of_week: number;
          end_time: string;
          id: string;
          interviewer_id: string;
          org_id: string;
          start_time: string;
          timezone: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day_of_week: number;
          end_time: string;
          id?: string;
          interviewer_id: string;
          org_id: string;
          start_time: string;
          timezone?: string;
        };
        Update: {
          created_at?: string;
          day_of_week?: number;
          end_time?: string;
          id?: string;
          interviewer_id?: string;
          org_id?: string;
          start_time?: string;
          timezone?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interviewer_availability_interviewer_id_fkey";
            columns: ["interviewer_id"];
            isOneToOne: false;
            referencedRelation: "interviewers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interviewer_availability_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      interviewers: {
        Row: {
          created_at: string;
          external_scheduling_url: string | null;
          google_calendar_id: string | null;
          id: string;
          is_active: boolean;
          org_id: string;
          scheduling_type: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          external_scheduling_url?: string | null;
          google_calendar_id?: string | null;
          id?: string;
          is_active?: boolean;
          org_id: string;
          scheduling_type?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          external_scheduling_url?: string | null;
          google_calendar_id?: string | null;
          id?: string;
          is_active?: boolean;
          org_id?: string;
          scheduling_type?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interviewers_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "interviewers_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      inventory_audit_logs: {
        Row: {
          audited_at: string;
          audited_by: string | null;
          id: string;
          item_id: string;
          notes: string | null;
          org_id: string;
          quantity_damaged: number;
          quantity_missing: number;
          quantity_on_hand: number;
        };
        ComputedFields: never;
        Insert: {
          audited_at?: string;
          audited_by?: string | null;
          id?: string;
          item_id: string;
          notes?: string | null;
          org_id: string;
          quantity_damaged?: number;
          quantity_missing?: number;
          quantity_on_hand: number;
        };
        Update: {
          audited_at?: string;
          audited_by?: string | null;
          id?: string;
          item_id?: string;
          notes?: string | null;
          org_id?: string;
          quantity_damaged?: number;
          quantity_missing?: number;
          quantity_on_hand?: number;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "container_manifest";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_shopping_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_items: {
        Row: {
          audited_by: string | null;
          category: Database["public"]["Enums"]["inventory_category"];
          condition_status: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at: string | null;
          description: string | null;
          id: string;
          load_last: boolean | null;
          location_id: string;
          name: string;
          notes: string | null;
          org_id: string;
          packing_priority: number | null;
          purchase_url: string | null;
          quantity_needed: number | null;
          quantity_on_hand: number;
          service_id: string | null;
          unit_cost: number | null;
          updated_at: string | null;
          usage_category: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year: number | null;
        };
        ComputedFields: never;
        Insert: {
          audited_by?: string | null;
          category?: Database["public"]["Enums"]["inventory_category"];
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          load_last?: boolean | null;
          location_id: string;
          name: string;
          notes?: string | null;
          org_id: string;
          packing_priority?: number | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number;
          service_id?: string | null;
          unit_cost?: number | null;
          updated_at?: string | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year?: number | null;
        };
        Update: {
          audited_by?: string | null;
          category?: Database["public"]["Enums"]["inventory_category"];
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          load_last?: boolean | null;
          location_id?: string;
          name?: string;
          notes?: string | null;
          org_id?: string;
          packing_priority?: number | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number;
          service_id?: string | null;
          unit_cost?: number | null;
          updated_at?: string | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_audited_by_fkey";
            columns: ["audited_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_org_id_service_id_fkey";
            columns: ["org_id", "service_id"];
            isOneToOne: false;
            referencedRelation: "camp_services";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "inventory_items_org_location_id_fkey";
            columns: ["org_id", "location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      inventory_locations: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          org_id: string;
          slug: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          org_id: string;
          slug: string;
          sort_order?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          org_id?: string;
          slug?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_locations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_transactions: {
        Row: {
          created_at: string | null;
          id: string;
          item_id: string;
          new_quantity: number;
          notes: string | null;
          org_id: string;
          performed_by: string | null;
          previous_quantity: number;
          quantity: number;
          transaction_type: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          item_id: string;
          new_quantity: number;
          notes?: string | null;
          org_id: string;
          performed_by?: string | null;
          previous_quantity: number;
          quantity: number;
          transaction_type: string;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          item_id?: string;
          new_quantity?: number;
          notes?: string | null;
          org_id?: string;
          performed_by?: string | null;
          previous_quantity?: number;
          quantity?: number;
          transaction_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "container_manifest";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_shopping_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_transactions_performed_by_fkey";
            columns: ["performed_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      kitchen_briefing_sends: {
        Row: {
          briefing_date: string;
          claimed_at: string;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          briefing_date: string;
          claimed_at?: string;
          id?: string;
          org_id: string;
        };
        Update: {
          briefing_date?: string;
          claimed_at?: string;
          id?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kitchen_briefing_sends_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      kitchen_briefing_settings: {
        Row: {
          created_at: string;
          enabled: boolean;
          org_id: string;
          recipient_email: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          enabled?: boolean;
          org_id: string;
          recipient_email?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          enabled?: boolean;
          org_id?: string;
          recipient_email?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kitchen_briefing_settings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      kitchen_daily_notes: {
        Row: {
          created_at: string | null;
          created_by: string | null;
          date: string;
          gluten_free_count: number | null;
          headcount_estimate: number | null;
          id: string;
          notes: string | null;
          org_id: string;
          updated_at: string | null;
          vegan_count: number | null;
          vegetarian_count: number | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          created_by?: string | null;
          date: string;
          gluten_free_count?: number | null;
          headcount_estimate?: number | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          updated_at?: string | null;
          vegan_count?: number | null;
          vegetarian_count?: number | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          created_by?: string | null;
          date?: string;
          gluten_free_count?: number | null;
          headcount_estimate?: number | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          updated_at?: string | null;
          vegan_count?: number | null;
          vegetarian_count?: number | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "kitchen_daily_notes_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      listing_flags: {
        Row: {
          created_at: string;
          id: string;
          listing_id: string;
          reason: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          listing_id: string;
          reason: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          listing_id?: string;
          reason?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listing_flags_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "listing_flags_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      listing_images: {
        Row: {
          created_at: string;
          id: string;
          listing_id: string;
          position: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          listing_id: string;
          position: number;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          listing_id?: string;
          position?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listing_images_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
        ];
      };
      listing_replies: {
        Row: {
          from_user_id: string;
          id: string;
          listing_id: string;
          sent_at: string;
        };
        ComputedFields: never;
        Insert: {
          from_user_id: string;
          id?: string;
          listing_id: string;
          sent_at?: string;
        };
        Update: {
          from_user_id?: string;
          id?: string;
          listing_id?: string;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listing_replies_from_user_id_fkey";
            columns: ["from_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "listing_replies_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
        ];
      };
      listings: {
        Row: {
          body: string;
          category: string;
          created_at: string;
          id: string;
          location: string | null;
          org_id: string | null;
          price: number | null;
          reply_email: string;
          scope: string;
          search_vector: unknown;
          status: string;
          subcategory: string | null;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          category: string;
          created_at?: string;
          id?: string;
          location?: string | null;
          org_id?: string | null;
          price?: number | null;
          reply_email: string;
          scope?: string;
          search_vector?: never;
          status?: string;
          subcategory?: string | null;
          title: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          category?: string;
          created_at?: string;
          id?: string;
          location?: string | null;
          org_id?: string | null;
          price?: number | null;
          reply_email?: string;
          scope?: string;
          search_vector?: never;
          status?: string;
          subcategory?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "listings_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      meeting_date_options: {
        Row: {
          created_at: string;
          ends_at: string | null;
          id: string;
          location: string | null;
          meeting_id: string;
          org_id: string;
          starts_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          ends_at?: string | null;
          id?: string;
          location?: string | null;
          meeting_id: string;
          org_id: string;
          starts_at: string;
        };
        Update: {
          created_at?: string;
          ends_at?: string | null;
          id?: string;
          location?: string | null;
          meeting_id?: string;
          org_id?: string;
          starts_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_date_options_meeting_id_fkey";
            columns: ["meeting_id"];
            isOneToOne: false;
            referencedRelation: "meetings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_date_options_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      meeting_rsvps: {
        Row: {
          created_at: string;
          date_option_id: string;
          id: string;
          meeting_id: string;
          org_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          date_option_id: string;
          id?: string;
          meeting_id: string;
          org_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          date_option_id?: string;
          id?: string;
          meeting_id?: string;
          org_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_rsvps_date_option_id_fkey";
            columns: ["date_option_id"];
            isOneToOne: false;
            referencedRelation: "meeting_date_options";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_rsvps_meeting_id_fkey";
            columns: ["meeting_id"];
            isOneToOne: false;
            referencedRelation: "meetings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_rsvps_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meeting_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      meetings: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_active: boolean;
          is_mandatory: boolean;
          org_id: string;
          target_group: string;
          title: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          is_mandatory?: boolean;
          org_id: string;
          target_group?: string;
          title: string;
          updated_at?: string;
          year?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          is_mandatory?: boolean;
          org_id?: string;
          target_group?: string;
          title?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "meetings_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      member_add_ons: {
        Row: {
          add_on_id: string;
          attested_by: string | null;
          created_at: string;
          external_transaction_ref: string | null;
          id: string;
          member_id: string;
          org_id: string;
          purchased_at: string | null;
          refunded_at: string | null;
          source: string;
          status: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          add_on_id: string;
          attested_by?: string | null;
          created_at?: string;
          external_transaction_ref?: string | null;
          id?: string;
          member_id: string;
          org_id: string;
          purchased_at?: string | null;
          refunded_at?: string | null;
          source: string;
          status: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          add_on_id?: string;
          attested_by?: string | null;
          created_at?: string;
          external_transaction_ref?: string | null;
          id?: string;
          member_id?: string;
          org_id?: string;
          purchased_at?: string | null;
          refunded_at?: string | null;
          source?: string;
          status?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_add_ons_add_on_id_org_id_fkey";
            columns: ["add_on_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "add_ons";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_attested_by_fkey";
            columns: ["attested_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_add_ons_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      member_camp_years: {
        Row: {
          arrival_date: string | null;
          arrival_time: string | null;
          attendance_response: string | null;
          bike_type_preference: string | null;
          build_arrival_date: string | null;
          burner_air_arrival_date: string | null;
          burner_air_arrival_time: string | null;
          burner_air_departure_date: string | null;
          burner_air_departure_time: string | null;
          burner_bus_arrival_date: string | null;
          burner_bus_arrival_time: string | null;
          burner_bus_departure_date: string | null;
          burner_bus_departure_time: string | null;
          container_item_count: number | null;
          container_service: string | null;
          container_shipping_notes: string | null;
          cook_or_clean_preference: string | null;
          created_at: string | null;
          departure_date: string | null;
          departure_time: string | null;
          departure_transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          has_will_call_ticket: boolean | null;
          id: string;
          is_build_week: boolean | null;
          is_strike: boolean | null;
          org_id: string;
          private_plane_arrival_date: string | null;
          private_plane_arrival_time: string | null;
          private_plane_departure_date: string | null;
          private_plane_departure_time: string | null;
          shelter_wizard_done: boolean;
          ticket_confirmation_number: string | null;
          ticket_notes: string | null;
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at: string | null;
          user_id: string;
          vehicle_pass_confirmation: string | null;
          vehicle_pass_status: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental: boolean | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          arrival_date?: string | null;
          arrival_time?: string | null;
          attendance_response?: string | null;
          bike_type_preference?: string | null;
          build_arrival_date?: string | null;
          burner_air_arrival_date?: string | null;
          burner_air_arrival_time?: string | null;
          burner_air_departure_date?: string | null;
          burner_air_departure_time?: string | null;
          burner_bus_arrival_date?: string | null;
          burner_bus_arrival_time?: string | null;
          burner_bus_departure_date?: string | null;
          burner_bus_departure_time?: string | null;
          container_item_count?: number | null;
          container_service?: string | null;
          container_shipping_notes?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          departure_time?: string | null;
          departure_transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          has_will_call_ticket?: boolean | null;
          id?: string;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          org_id: string;
          private_plane_arrival_date?: string | null;
          private_plane_arrival_time?: string | null;
          private_plane_departure_date?: string | null;
          private_plane_departure_time?: string | null;
          shelter_wizard_done?: boolean;
          ticket_confirmation_number?: string | null;
          ticket_notes?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at?: string | null;
          user_id: string;
          vehicle_pass_confirmation?: string | null;
          vehicle_pass_status?: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental?: boolean | null;
          year: number;
        };
        Update: {
          arrival_date?: string | null;
          arrival_time?: string | null;
          attendance_response?: string | null;
          bike_type_preference?: string | null;
          build_arrival_date?: string | null;
          burner_air_arrival_date?: string | null;
          burner_air_arrival_time?: string | null;
          burner_air_departure_date?: string | null;
          burner_air_departure_time?: string | null;
          burner_bus_arrival_date?: string | null;
          burner_bus_arrival_time?: string | null;
          burner_bus_departure_date?: string | null;
          burner_bus_departure_time?: string | null;
          container_item_count?: number | null;
          container_service?: string | null;
          container_shipping_notes?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          departure_time?: string | null;
          departure_transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          has_will_call_ticket?: boolean | null;
          id?: string;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          org_id?: string;
          private_plane_arrival_date?: string | null;
          private_plane_arrival_time?: string | null;
          private_plane_departure_date?: string | null;
          private_plane_departure_time?: string | null;
          shelter_wizard_done?: boolean;
          ticket_confirmation_number?: string | null;
          ticket_notes?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          updated_at?: string | null;
          user_id?: string;
          vehicle_pass_confirmation?: string | null;
          vehicle_pass_status?: Database["public"]["Enums"]["vehicle_pass_status"] | null;
          wants_bike_rental?: boolean | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_camp_years_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_camp_years_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_checklist_progress: {
        Row: {
          completed: boolean | null;
          created_at: string | null;
          id: string;
          item_id: string;
          org_id: string;
          updated_at: string | null;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          completed?: boolean | null;
          created_at?: string | null;
          id?: string;
          item_id: string;
          org_id: string;
          updated_at?: string | null;
          user_id: string;
          year: number;
        };
        Update: {
          completed?: boolean | null;
          created_at?: string | null;
          id?: string;
          item_id?: string;
          org_id?: string;
          updated_at?: string | null;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_checklist_progress_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "checklist_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_checklist_progress_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_checklist_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_commitments: {
        Row: {
          commitment_id: string;
          created_at: string;
          id: string;
          member_id: string;
          org_id: string;
          updated_at: string;
          value: NonNullable<Json>;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          commitment_id: string;
          created_at?: string;
          id?: string;
          member_id: string;
          org_id: string;
          updated_at?: string;
          value: NonNullable<Json>;
          year: number;
        };
        Update: {
          commitment_id?: string;
          created_at?: string;
          id?: string;
          member_id?: string;
          org_id?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_commitments_commitment_id_org_id_fkey";
            columns: ["commitment_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "commitments";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_member_id_fkey";
            columns: ["member_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_commitments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      member_custom_checklist_items: {
        Row: {
          category_id: string;
          completed: boolean | null;
          created_at: string | null;
          id: string;
          name: string;
          org_id: string;
          updated_at: string | null;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          completed?: boolean | null;
          created_at?: string | null;
          id?: string;
          name: string;
          org_id: string;
          updated_at?: string | null;
          user_id: string;
          year: number;
        };
        Update: {
          category_id?: string;
          completed?: boolean | null;
          created_at?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          updated_at?: string | null;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_custom_checklist_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "checklist_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_checklist_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_custom_packing_items: {
        Row: {
          category_id: string;
          created_at: string | null;
          id: string;
          name: string;
          notes: string | null;
          org_id: string;
          status: string;
          updated_at: string | null;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          org_id: string;
          status?: string;
          updated_at?: string | null;
          user_id: string;
          year: number;
        };
        Update: {
          category_id?: string;
          created_at?: string | null;
          id?: string;
          name?: string;
          notes?: string | null;
          org_id?: string;
          status?: string;
          updated_at?: string | null;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_custom_packing_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "packing_list_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_custom_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_group_members: {
        Row: {
          created_at: string;
          group_id: string;
          id: string;
          invited_by: string | null;
          org_id: string;
          profile_id: string;
          role: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_id: string;
          id?: string;
          invited_by?: string | null;
          org_id: string;
          profile_id: string;
          role?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          group_id?: string;
          id?: string;
          invited_by?: string | null;
          org_id?: string;
          profile_id?: string;
          role?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_group_members_org_id_group_id_fkey";
            columns: ["org_id", "group_id"];
            isOneToOne: false;
            referencedRelation: "member_groups";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_group_members_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_groups: {
        Row: {
          created_at: string;
          id: string;
          leader_profile_id: string | null;
          name: string | null;
          org_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          leader_profile_id?: string | null;
          name?: string | null;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          leader_profile_id?: string | null;
          name?: string | null;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_leader_profile_id_fkey";
            columns: ["leader_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_groups_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      member_packing_items: {
        Row: {
          created_at: string | null;
          id: string;
          item_id: string;
          member_notes: string | null;
          org_id: string;
          status: string;
          updated_at: string | null;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          item_id: string;
          member_notes?: string | null;
          org_id: string;
          status?: string;
          updated_at?: string | null;
          user_id: string;
          year: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          item_id?: string;
          member_notes?: string | null;
          org_id?: string;
          status?: string;
          updated_at?: string | null;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "member_packing_items_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "packing_list_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_packing_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_packing_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_photo_export_jobs: {
        Row: {
          completed_at: string | null;
          created_at: string;
          error_message: string | null;
          file_name: string;
          file_size_bytes: number | null;
          filters: NonNullable<Json>;
          id: string;
          org_id: string;
          photos_failed: number;
          photos_included: number;
          photos_missing: number;
          profile_ids: string[];
          requested_by_profile_id: string | null;
          started_at: string | null;
          status: string;
          storage_path: string | null;
          total_members: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          error_message?: string | null;
          file_name: string;
          file_size_bytes?: number | null;
          filters?: NonNullable<Json>;
          id?: string;
          org_id: string;
          photos_failed?: number;
          photos_included?: number;
          photos_missing?: number;
          profile_ids?: string[];
          requested_by_profile_id?: string | null;
          started_at?: string | null;
          status?: string;
          storage_path?: string | null;
          total_members?: number;
          updated_at?: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          error_message?: string | null;
          file_name?: string;
          file_size_bytes?: number | null;
          filters?: NonNullable<Json>;
          id?: string;
          org_id?: string;
          photos_failed?: number;
          photos_included?: number;
          photos_missing?: number;
          profile_ids?: string[];
          requested_by_profile_id?: string | null;
          started_at?: string | null;
          status?: string;
          storage_path?: string | null;
          total_members?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_photo_export_jobs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_photo_export_jobs_requested_by_profile_id_fkey";
            columns: ["requested_by_profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_tag_assignments: {
        Row: {
          assigned_at: string | null;
          assigned_by: string | null;
          id: string;
          org_id: string;
          tag_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          id?: string;
          org_id: string;
          tag_id: string;
          user_id: string;
        };
        Update: {
          assigned_at?: string | null;
          assigned_by?: string | null;
          id?: string;
          org_id?: string;
          tag_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_tag_assignments_org_id_tag_id_fkey";
            columns: ["org_id", "tag_id"];
            isOneToOne: false;
            referencedRelation: "member_tags";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "member_tag_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_tags: {
        Row: {
          color: string | null;
          created_at: string | null;
          description: string | null;
          id: string;
          name: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          color?: string | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name: string;
          org_id: string;
        };
        Update: {
          color?: string | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "member_tags_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_ingredients: {
        Row: {
          created_at: string | null;
          id: string;
          ingredient: string;
          menu_item_id: string;
          notes: string | null;
          org_id: string;
          quantity_per_person: number | null;
          unit: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          ingredient: string;
          menu_item_id: string;
          notes?: string | null;
          org_id: string;
          quantity_per_person?: number | null;
          unit?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          ingredient?: string;
          menu_item_id?: string;
          notes?: string | null;
          org_id?: string;
          quantity_per_person?: number | null;
          unit?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "menu_ingredients_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_ingredients_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_items: {
        Row: {
          created_at: string | null;
          created_by: string | null;
          date: string;
          description: string | null;
          id: string;
          is_active: boolean | null;
          is_gluten_free: boolean | null;
          is_vegan: boolean | null;
          is_vegetarian: boolean | null;
          lead_assignment: string | null;
          meal_type: string;
          name: string;
          org_id: string;
          per_capita_quantity: number | null;
          prep_notes: string | null;
          station_assignment: string | null;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          created_by?: string | null;
          date: string;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          is_gluten_free?: boolean | null;
          is_vegan?: boolean | null;
          is_vegetarian?: boolean | null;
          lead_assignment?: string | null;
          meal_type: string;
          name: string;
          org_id: string;
          per_capita_quantity?: number | null;
          prep_notes?: string | null;
          station_assignment?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          created_by?: string | null;
          date?: string;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          is_gluten_free?: boolean | null;
          is_vegan?: boolean | null;
          is_vegetarian?: boolean | null;
          lead_assignment?: string | null;
          meal_type?: string;
          name?: string;
          org_id?: string;
          per_capita_quantity?: number | null;
          prep_notes?: string | null;
          station_assignment?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "menu_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      migration_id_map: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          source_table: string;
          source_uuid: string;
          target_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          source_table: string;
          source_uuid: string;
          target_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          source_table?: string;
          source_uuid?: string;
          target_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "migration_id_map_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      migration_sessions: {
        Row: {
          created_at: string;
          encrypted_service_role_key: string;
          expires_at: string;
          id: string;
          org_id: string;
          project_url: string;
          revoked_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          encrypted_service_role_key: string;
          expires_at?: string;
          id?: string;
          org_id: string;
          project_url: string;
          revoked_at?: string | null;
        };
        Update: {
          created_at?: string;
          encrypted_service_role_key?: string;
          expires_at?: string;
          id?: string;
          org_id?: string;
          project_url?: string;
          revoked_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "migration_sessions_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_log: {
        Row: {
          body: string;
          category: string;
          created_at: string;
          data: Json | null;
          error: string | null;
          id: string;
          org_id: string;
          sent_at: string | null;
          status: string | null;
          title: string;
          user_ids: string[];
        };
        ComputedFields: never;
        Insert: {
          body: string;
          category: string;
          created_at?: string;
          data?: Json | null;
          error?: string | null;
          id?: string;
          org_id: string;
          sent_at?: string | null;
          status?: string | null;
          title: string;
          user_ids: string[];
        };
        Update: {
          body?: string;
          category?: string;
          created_at?: string;
          data?: Json | null;
          error?: string | null;
          id?: string;
          org_id?: string;
          sent_at?: string | null;
          status?: string | null;
          title?: string;
          user_ids?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "notification_log_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_reads: {
        Row: {
          notification_id: string;
          org_id: string;
          profile_id: string;
          read_at: string;
        };
        ComputedFields: never;
        Insert: {
          notification_id: string;
          org_id: string;
          profile_id: string;
          read_at?: string;
        };
        Update: {
          notification_id?: string;
          org_id?: string;
          profile_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "notification_log";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_reads_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      oauth_clients: {
        Row: {
          client_id: string;
          client_secret_hash: string | null;
          client_secret_ref: string | null;
          created_at: string;
          id: string;
          last_used_at: string | null;
          name: string;
          org_id: string | null;
          redirect_uris: string[];
          requires_short_session: boolean;
          revoked_at: string | null;
          supabase_client_id: string | null;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          client_id: string;
          client_secret_hash?: string | null;
          client_secret_ref?: string | null;
          created_at?: string;
          id?: string;
          last_used_at?: string | null;
          name: string;
          org_id?: string | null;
          redirect_uris: string[];
          requires_short_session?: boolean;
          revoked_at?: string | null;
          supabase_client_id?: string | null;
          type: string;
        };
        Update: {
          client_id?: string;
          client_secret_hash?: string | null;
          client_secret_ref?: string | null;
          created_at?: string;
          id?: string;
          last_used_at?: string | null;
          name?: string;
          org_id?: string | null;
          redirect_uris?: string[];
          requires_short_session?: boolean;
          revoked_at?: string | null;
          supabase_client_id?: string | null;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "oauth_clients_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      org_abilities: {
        Row: {
          action: string;
          conditions: Json | null;
          created_at: string | null;
          id: string;
          inverted: boolean | null;
          org_id: string;
          role: string;
          subject: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          conditions?: Json | null;
          created_at?: string | null;
          id?: string;
          inverted?: boolean | null;
          org_id: string;
          role: string;
          subject: string;
        };
        Update: {
          action?: string;
          conditions?: Json | null;
          created_at?: string | null;
          id?: string;
          inverted?: boolean | null;
          org_id?: string;
          role?: string;
          subject?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_abilities_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      org_configs: {
        Row: {
          feature_flags: NonNullable<Json>;
          org_id: string;
          plan_tier: string | null;
          synced_at: string;
        };
        ComputedFields: never;
        Insert: {
          feature_flags?: NonNullable<Json>;
          org_id: string;
          plan_tier?: string | null;
          synced_at?: string;
        };
        Update: {
          feature_flags?: NonNullable<Json>;
          org_id?: string;
          plan_tier?: string | null;
          synced_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_configs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      org_content: {
        Row: {
          created_at: string | null;
          id: string;
          key: string;
          org_id: string;
          updated_at: string | null;
          updated_by: string | null;
          value_rich: Json | null;
          value_text: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          key: string;
          org_id: string;
          updated_at?: string | null;
          updated_by?: string | null;
          value_rich?: Json | null;
          value_text?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          key?: string;
          org_id?: string;
          updated_at?: string | null;
          updated_by?: string | null;
          value_rich?: Json | null;
          value_text?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "org_content_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "org_content_updated_by_profiles_id_fk";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      org_google_connections: {
        Row: {
          access_token: string;
          calendar_id: string | null;
          calendar_name: string | null;
          connected_by_user_id: string | null;
          created_at: string;
          credentials_vault_id: string | null;
          granted_scopes: string[];
          id: string;
          org_id: string;
          refresh_token: string;
          token_expires_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          access_token: string;
          calendar_id?: string | null;
          calendar_name?: string | null;
          connected_by_user_id?: string | null;
          created_at?: string;
          credentials_vault_id?: string | null;
          granted_scopes?: string[];
          id?: string;
          org_id: string;
          refresh_token: string;
          token_expires_at: string;
          updated_at?: string;
        };
        Update: {
          access_token?: string;
          calendar_id?: string | null;
          calendar_name?: string | null;
          connected_by_user_id?: string | null;
          created_at?: string;
          credentials_vault_id?: string | null;
          granted_scopes?: string[];
          id?: string;
          org_id?: string;
          refresh_token?: string;
          token_expires_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_google_connections_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      org_integrations: {
        Row: {
          category: string;
          created_at: string;
          credentials: NonNullable<Json>;
          credentials_vault_id: string | null;
          id: string;
          is_active: boolean;
          metadata: NonNullable<Json>;
          org_id: string | null;
          provider: string;
          scope: string;
          updated_at: string;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          category?: string;
          created_at?: string;
          credentials?: NonNullable<Json>;
          credentials_vault_id?: string | null;
          id?: string;
          is_active?: boolean;
          metadata?: NonNullable<Json>;
          org_id?: string | null;
          provider: string;
          scope?: string;
          updated_at?: string;
          verified_at?: string | null;
        };
        Update: {
          category?: string;
          created_at?: string;
          credentials?: NonNullable<Json>;
          credentials_vault_id?: string | null;
          id?: string;
          is_active?: boolean;
          metadata?: NonNullable<Json>;
          org_id?: string | null;
          provider?: string;
          scope?: string;
          updated_at?: string;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "org_integrations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          auth_custom_domain: string | null;
          auth_custom_domain_verified_at: string | null;
          auth_legal_copy: string | null;
          auth_logo_url: string | null;
          auth_primary_color: string | null;
          auth_show_powered_by: boolean;
          community_id: string | null;
          contact_email: string | null;
          created_at: string | null;
          crowded_chapter_id: string | null;
          crowded_org_id: string | null;
          crowded_status: string | null;
          custom_domain: string | null;
          custom_domain_verified_at: string | null;
          description: string | null;
          features: Json | null;
          financial_provider: string | null;
          hero_url: string | null;
          id: string;
          last_stripe_event_at: string | null;
          logo_url: string | null;
          min_member_shifts: number;
          name: string;
          onboarding_dismissed: boolean | null;
          owner_supabase_user_id: string | null;
          plan: string | null;
          plan_expires_at: string | null;
          preset: string | null;
          public_profile_enabled: boolean;
          settings: Json | null;
          slug: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          tagline: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          auth_custom_domain?: string | null;
          auth_custom_domain_verified_at?: string | null;
          auth_legal_copy?: string | null;
          auth_logo_url?: string | null;
          auth_primary_color?: string | null;
          auth_show_powered_by?: boolean;
          community_id?: string | null;
          contact_email?: string | null;
          created_at?: string | null;
          crowded_chapter_id?: string | null;
          crowded_org_id?: string | null;
          crowded_status?: string | null;
          custom_domain?: string | null;
          custom_domain_verified_at?: string | null;
          description?: string | null;
          features?: Json | null;
          financial_provider?: string | null;
          hero_url?: string | null;
          id?: string;
          last_stripe_event_at?: string | null;
          logo_url?: string | null;
          min_member_shifts?: number;
          name: string;
          onboarding_dismissed?: boolean | null;
          owner_supabase_user_id?: string | null;
          plan?: string | null;
          plan_expires_at?: string | null;
          preset?: string | null;
          public_profile_enabled?: boolean;
          settings?: Json | null;
          slug: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          tagline?: string | null;
          updated_at?: string | null;
        };
        Update: {
          auth_custom_domain?: string | null;
          auth_custom_domain_verified_at?: string | null;
          auth_legal_copy?: string | null;
          auth_logo_url?: string | null;
          auth_primary_color?: string | null;
          auth_show_powered_by?: boolean;
          community_id?: string | null;
          contact_email?: string | null;
          created_at?: string | null;
          crowded_chapter_id?: string | null;
          crowded_org_id?: string | null;
          crowded_status?: string | null;
          custom_domain?: string | null;
          custom_domain_verified_at?: string | null;
          description?: string | null;
          features?: Json | null;
          financial_provider?: string | null;
          hero_url?: string | null;
          id?: string;
          last_stripe_event_at?: string | null;
          logo_url?: string | null;
          min_member_shifts?: number;
          name?: string;
          onboarding_dismissed?: boolean | null;
          owner_supabase_user_id?: string | null;
          plan?: string | null;
          plan_expires_at?: string | null;
          preset?: string | null;
          public_profile_enabled?: boolean;
          settings?: Json | null;
          slug?: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          tagline?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "organizations_community_id_fkey";
            columns: ["community_id"];
            isOneToOne: false;
            referencedRelation: "communities";
            referencedColumns: ["id"];
          },
        ];
      };
      outbound_webhook_deliveries: {
        Row: {
          attempts: number;
          created_at: string;
          delivered_at: string | null;
          endpoint_id: string;
          event_id: string;
          event_type: string;
          id: string;
          last_error: string | null;
          org_id: string;
          payload_hash: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          delivered_at?: string | null;
          endpoint_id: string;
          event_id: string;
          event_type: string;
          id?: string;
          last_error?: string | null;
          org_id: string;
          payload_hash: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          delivered_at?: string | null;
          endpoint_id?: string;
          event_id?: string;
          event_type?: string;
          id?: string;
          last_error?: string | null;
          org_id?: string;
          payload_hash?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "outbound_webhook_deliveries_endpoint_id_fkey";
            columns: ["endpoint_id"];
            isOneToOne: false;
            referencedRelation: "outbound_webhook_endpoints";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "outbound_webhook_deliveries_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      outbound_webhook_endpoints: {
        Row: {
          consecutive_failures: number;
          created_at: string;
          event_filters: string[];
          id: string;
          is_active: boolean;
          last_delivery_at: string | null;
          last_failure_at: string | null;
          org_id: string;
          secret: string;
          updated_at: string;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          consecutive_failures?: number;
          created_at?: string;
          event_filters?: string[];
          id?: string;
          is_active?: boolean;
          last_delivery_at?: string | null;
          last_failure_at?: string | null;
          org_id: string;
          secret: string;
          updated_at?: string;
          url: string;
        };
        Update: {
          consecutive_failures?: number;
          created_at?: string;
          event_filters?: string[];
          id?: string;
          is_active?: boolean;
          last_delivery_at?: string | null;
          last_failure_at?: string | null;
          org_id?: string;
          secret?: string;
          updated_at?: string;
          url?: string;
        };
        Relationships: [
          {
            foreignKeyName: "outbound_webhook_endpoints_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_catalog_items: {
        Row: {
          category: string;
          created_at: string;
          default_qty: number;
          description: string | null;
          id: string;
          name: string;
          status: string;
          submitter_id: string;
          tags: string[];
          unit: string | null;
          vote_score: number;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string;
          default_qty?: number;
          description?: string | null;
          id?: string;
          name: string;
          status?: string;
          submitter_id: string;
          tags?: string[];
          unit?: string | null;
          vote_score?: number;
        };
        Update: {
          category?: string;
          created_at?: string;
          default_qty?: number;
          description?: string | null;
          id?: string;
          name?: string;
          status?: string;
          submitter_id?: string;
          tags?: string[];
          unit?: string | null;
          vote_score?: number;
        };
        Relationships: [
          {
            foreignKeyName: "packing_catalog_items_submitter_id_fkey";
            columns: ["submitter_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_catalog_votes: {
        Row: {
          catalog_item_id: string;
          created_at: string;
          id: string;
          supabase_user_id: string;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          catalog_item_id: string;
          created_at?: string;
          id?: string;
          supabase_user_id: string;
          value: number;
        };
        Update: {
          catalog_item_id?: string;
          created_at?: string;
          id?: string;
          supabase_user_id?: string;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "packing_catalog_votes_catalog_item_id_fkey";
            columns: ["catalog_item_id"];
            isOneToOne: false;
            referencedRelation: "packing_catalog_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "packing_catalog_votes_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_item_placements: {
        Row: {
          container_id: string;
          id: string;
          slug: string;
          supabase_user_id: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          container_id: string;
          id?: string;
          slug: string;
          supabase_user_id: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          container_id?: string;
          id?: string;
          slug?: string;
          supabase_user_id?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "packing_item_placements_container_id_fkey";
            columns: ["container_id"];
            isOneToOne: false;
            referencedRelation: "containers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "packing_item_placements_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_item_status: {
        Row: {
          id: string;
          member_notes: string | null;
          slug: string;
          status: string;
          supabase_user_id: string;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          member_notes?: string | null;
          slug: string;
          status?: string;
          supabase_user_id: string;
          updated_at?: string;
          year: number;
        };
        Update: {
          id?: string;
          member_notes?: string | null;
          slug?: string;
          status?: string;
          supabase_user_id?: string;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "packing_item_status_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_list_categories: {
        Row: {
          created_at: string | null;
          id: string;
          name: string;
          org_id: string;
          sort_order: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          name: string;
          org_id: string;
          sort_order?: number | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "packing_list_categories_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_list_items: {
        Row: {
          category_id: string;
          created_at: string | null;
          id: string;
          name: string;
          notes: string | null;
          org_id: string;
          overrides_slug: string | null;
          sort_order: number | null;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          org_id: string;
          overrides_slug?: string | null;
          sort_order?: number | null;
        };
        Update: {
          category_id?: string;
          created_at?: string | null;
          id?: string;
          name?: string;
          notes?: string | null;
          org_id?: string;
          overrides_slug?: string | null;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "packing_list_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "packing_list_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "packing_list_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_template_hides_org: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          slug: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          slug?: string;
        };
        Relationships: [
          {
            foreignKeyName: "packing_template_hides_org_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_template_hides_user: {
        Row: {
          created_at: string;
          id: string;
          slug: string;
          supabase_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          slug: string;
          supabase_user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          slug?: string;
          supabase_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "packing_template_hides_user_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      packing_template_items: {
        Row: {
          category: string;
          contested: string | null;
          created_at: string;
          id: string;
          name: string;
          notes: string | null;
          qty: number | null;
          shelters: string[];
          slug: string;
          sort_order: number;
          source: string | null;
          source_list: string;
          unit: string | null;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          contested?: string | null;
          created_at?: string;
          id?: string;
          name: string;
          notes?: string | null;
          qty?: number | null;
          shelters?: string[];
          slug: string;
          sort_order?: number;
          source?: string | null;
          source_list?: string;
          unit?: string | null;
        };
        Update: {
          category?: string;
          contested?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          notes?: string | null;
          qty?: number | null;
          shelters?: string[];
          slug?: string;
          sort_order?: number;
          source?: string | null;
          source_list?: string;
          unit?: string | null;
        };
        Relationships: [];
      };
      packing_template_source_joins_user: {
        Row: {
          created_at: string;
          id: string;
          source_list: string;
          supabase_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          source_list: string;
          supabase_user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          source_list?: string;
          supabase_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "packing_template_source_joins_user_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      page_blocks: {
        Row: {
          blocks: NonNullable<Json>;
          org_id: string | null;
          page_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          blocks?: NonNullable<Json>;
          org_id?: string | null;
          page_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          blocks?: NonNullable<Json>;
          org_id?: string | null;
          page_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "page_blocks_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "page_blocks_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      payments: {
        Row: {
          amount: number;
          created_at: string | null;
          crowded_intent_id: string | null;
          crowded_payment_id: string | null;
          dues_collection_id: string | null;
          givebutter_transaction_id: string | null;
          id: string;
          org_id: string;
          payment_date: string | null;
          payment_method: string | null;
          payment_status: string | null;
          payment_url: string | null;
          raw_webhook_data: Json | null;
          refunded_at: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string | null;
          crowded_intent_id?: string | null;
          crowded_payment_id?: string | null;
          dues_collection_id?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          org_id: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          payment_url?: string | null;
          raw_webhook_data?: Json | null;
          refunded_at?: string | null;
          user_id?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          crowded_intent_id?: string | null;
          crowded_payment_id?: string | null;
          dues_collection_id?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          org_id?: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          payment_url?: string | null;
          raw_webhook_data?: Json | null;
          refunded_at?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_dues_collection_id_fkey";
            columns: ["dues_collection_id"];
            isOneToOne: false;
            referencedRelation: "dues_collections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      personal_items: {
        Row: {
          catalog_item_id: string | null;
          category: string;
          container_id: string | null;
          created_at: string;
          id: string;
          name: string;
          notes: string | null;
          overrides_slug: string | null;
          qty: number;
          supabase_user_id: string;
          tags: string[];
          unit: string | null;
        };
        ComputedFields: never;
        Insert: {
          catalog_item_id?: string | null;
          category: string;
          container_id?: string | null;
          created_at?: string;
          id?: string;
          name: string;
          notes?: string | null;
          overrides_slug?: string | null;
          qty?: number;
          supabase_user_id: string;
          tags?: string[];
          unit?: string | null;
        };
        Update: {
          catalog_item_id?: string | null;
          category?: string;
          container_id?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          notes?: string | null;
          overrides_slug?: string | null;
          qty?: number;
          supabase_user_id?: string;
          tags?: string[];
          unit?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "personal_items_catalog_item_id_fkey";
            columns: ["catalog_item_id"];
            isOneToOne: false;
            referencedRelation: "packing_catalog_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personal_items_container_id_fkey";
            columns: ["container_id"];
            isOneToOne: false;
            referencedRelation: "containers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personal_items_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      phone_verifications: {
        Row: {
          country_code: string | null;
          created_at: string | null;
          id: string;
          org_id: string;
          otp_code: string | null;
          otp_expires_at: string | null;
          phone_number: string;
          user_id: string;
          verification_attempts: number | null;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          country_code?: string | null;
          created_at?: string | null;
          id?: string;
          org_id: string;
          otp_code?: string | null;
          otp_expires_at?: string | null;
          phone_number: string;
          user_id: string;
          verification_attempts?: number | null;
          verified_at?: string | null;
        };
        Update: {
          country_code?: string | null;
          created_at?: string | null;
          id?: string;
          org_id?: string;
          otp_code?: string | null;
          otp_expires_at?: string | null;
          phone_number?: string;
          user_id?: string;
          verification_attempts?: number | null;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "phone_verifications_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "phone_verifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      platform_staff: {
        Row: {
          created_at: string;
          note: string | null;
          supabase_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          note?: string | null;
          supabase_user_id: string;
        };
        Update: {
          created_at?: string;
          note?: string | null;
          supabase_user_id?: string;
        };
        Relationships: [];
      };
      playa_resources: {
        Row: {
          category: string;
          created_at: string | null;
          external_url: string | null;
          first_timer_only: boolean | null;
          icon: string | null;
          id: string;
          org_id: string;
          sort_order: number | null;
          summary: string | null;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string | null;
          external_url?: string | null;
          first_timer_only?: boolean | null;
          icon?: string | null;
          id?: string;
          org_id: string;
          sort_order?: number | null;
          summary?: string | null;
          title: string;
        };
        Update: {
          category?: string;
          created_at?: string | null;
          external_url?: string | null;
          first_timer_only?: boolean | null;
          icon?: string | null;
          id?: string;
          org_id?: string;
          sort_order?: number | null;
          summary?: string | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "playa_resources_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      pricing_windows: {
        Row: {
          base_amount: number;
          created_at: string | null;
          ends_at: string;
          fee_tier_id: string;
          id: string;
          max_amount: number | null;
          min_amount: number | null;
          name: string;
          org_id: string;
          starts_at: string;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          base_amount: number;
          created_at?: string | null;
          ends_at: string;
          fee_tier_id: string;
          id?: string;
          max_amount?: number | null;
          min_amount?: number | null;
          name: string;
          org_id: string;
          starts_at: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          base_amount?: number;
          created_at?: string | null;
          ends_at?: string;
          fee_tier_id?: string;
          id?: string;
          max_amount?: number | null;
          min_amount?: number | null;
          name?: string;
          org_id?: string;
          starts_at?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "pricing_windows_fee_tier_id_fkey";
            columns: ["fee_tier_id"];
            isOneToOne: false;
            referencedRelation: "fee_tiers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pricing_windows_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_calendar_feed_tokens: {
        Row: {
          created_at: string;
          org_id: string;
          profile_id: string;
          token: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          org_id: string;
          profile_id: string;
          token: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          org_id?: string;
          profile_id?: string;
          token?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_calendar_feed_tokens_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_calendar_feed_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      profile_edit_logs: {
        Row: {
          changes: NonNullable<Json>;
          created_at: string;
          editor_user_id: string;
          id: string;
          org_id: string;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          changes?: NonNullable<Json>;
          created_at?: string;
          editor_user_id: string;
          id?: string;
          org_id: string;
          profile_id: string;
        };
        Update: {
          changes?: NonNullable<Json>;
          created_at?: string;
          editor_user_id?: string;
          id?: string;
          org_id?: string;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_edit_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profile_edit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      profiles: {
        Row: {
          admin_notification_prefs: Json | null;
          admin_roles: string[] | null;
          bike_rental_interest: boolean | null;
          bio: string | null;
          birthday: string | null;
          burning_man_before: boolean | null;
          created_at: string | null;
          crowded_contact_id: string | null;
          crowded_sync_pending: boolean | null;
          custom_fields: Json | null;
          dietary_restrictions: string[] | null;
          directory_name_display: string;
          email: string | null;
          email_marketing_opt_in: boolean | null;
          emergency_contact: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emergency_contact_relationship: string | null;
          first_name: string;
          has_epipen: boolean | null;
          home_city: string | null;
          id: string;
          invited_at: string | null;
          is_747_alumni: boolean | null;
          is_developer: boolean | null;
          is_test_account: boolean;
          last_name: string;
          marketing_opt_in_at: string | null;
          marketing_opt_out_at: string | null;
          meownual_acknowledged_at: string | null;
          name: string | null;
          notifications_last_seen_at: string | null;
          onboarding_password_done: boolean;
          org_id: string;
          other_allergies: string | null;
          phone: string | null;
          playa_name: string | null;
          profile_photo_original_path: string | null;
          profile_photo_path: string | null;
          push_notification_prefs: Json | null;
          referral_code: string;
          referred_by_user_id: string | null;
          role: string | null;
          selected_dues_tier: string | null;
          shift_capabilities: string[] | null;
          show_socials_in_directory: boolean | null;
          sms_opt_in: boolean | null;
          social_media: Json | null;
          status: string | null;
          supabase_user_id: string | null;
          team_interests: string[] | null;
          tshirt_size: string | null;
          updated_at: string | null;
          whatsapp_joined_at: string | null;
          whatsapp_opt_in: boolean | null;
          year_joined: number | null;
        };
        ComputedFields: never;
        Insert: {
          admin_notification_prefs?: Json | null;
          admin_roles?: string[] | null;
          bike_rental_interest?: boolean | null;
          bio?: string | null;
          birthday?: string | null;
          burning_man_before?: boolean | null;
          created_at?: string | null;
          crowded_contact_id?: string | null;
          crowded_sync_pending?: boolean | null;
          custom_fields?: Json | null;
          dietary_restrictions?: string[] | null;
          directory_name_display?: string;
          email?: string | null;
          email_marketing_opt_in?: boolean | null;
          emergency_contact?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emergency_contact_relationship?: string | null;
          first_name?: string;
          has_epipen?: boolean | null;
          home_city?: string | null;
          id: string;
          invited_at?: string | null;
          is_747_alumni?: boolean | null;
          is_developer?: boolean | null;
          is_test_account?: boolean;
          last_name?: string;
          marketing_opt_in_at?: string | null;
          marketing_opt_out_at?: string | null;
          meownual_acknowledged_at?: string | null;
          name?: never;
          notifications_last_seen_at?: string | null;
          onboarding_password_done?: boolean;
          org_id: string;
          other_allergies?: string | null;
          phone?: string | null;
          playa_name?: string | null;
          profile_photo_original_path?: string | null;
          profile_photo_path?: string | null;
          push_notification_prefs?: Json | null;
          referral_code: string;
          referred_by_user_id?: string | null;
          role?: string | null;
          selected_dues_tier?: string | null;
          shift_capabilities?: string[] | null;
          show_socials_in_directory?: boolean | null;
          sms_opt_in?: boolean | null;
          social_media?: Json | null;
          status?: string | null;
          supabase_user_id?: string | null;
          team_interests?: string[] | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          whatsapp_joined_at?: string | null;
          whatsapp_opt_in?: boolean | null;
          year_joined?: number | null;
        };
        Update: {
          admin_notification_prefs?: Json | null;
          admin_roles?: string[] | null;
          bike_rental_interest?: boolean | null;
          bio?: string | null;
          birthday?: string | null;
          burning_man_before?: boolean | null;
          created_at?: string | null;
          crowded_contact_id?: string | null;
          crowded_sync_pending?: boolean | null;
          custom_fields?: Json | null;
          dietary_restrictions?: string[] | null;
          directory_name_display?: string;
          email?: string | null;
          email_marketing_opt_in?: boolean | null;
          emergency_contact?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emergency_contact_relationship?: string | null;
          first_name?: string;
          has_epipen?: boolean | null;
          home_city?: string | null;
          id?: string;
          invited_at?: string | null;
          is_747_alumni?: boolean | null;
          is_developer?: boolean | null;
          is_test_account?: boolean;
          last_name?: string;
          marketing_opt_in_at?: string | null;
          marketing_opt_out_at?: string | null;
          meownual_acknowledged_at?: string | null;
          name?: never;
          notifications_last_seen_at?: string | null;
          onboarding_password_done?: boolean;
          org_id?: string;
          other_allergies?: string | null;
          phone?: string | null;
          playa_name?: string | null;
          profile_photo_original_path?: string | null;
          profile_photo_path?: string | null;
          push_notification_prefs?: Json | null;
          referral_code?: string;
          referred_by_user_id?: string | null;
          role?: string | null;
          selected_dues_tier?: string | null;
          shift_capabilities?: string[] | null;
          show_socials_in_directory?: boolean | null;
          sms_opt_in?: boolean | null;
          social_media?: Json | null;
          status?: string | null;
          supabase_user_id?: string | null;
          team_interests?: string[] | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          whatsapp_joined_at?: string | null;
          whatsapp_opt_in?: boolean | null;
          year_joined?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      public_api_keys: {
        Row: {
          created_at: string;
          id: string;
          key_hash: string;
          key_prefix: string;
          label: string;
          last_used_at: string | null;
          revoked_at: string | null;
          scopes: string[];
          supabase_user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          key_hash: string;
          key_prefix: string;
          label: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          scopes?: string[];
          supabase_user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          key_hash?: string;
          key_prefix?: string;
          label?: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          scopes?: string[];
          supabase_user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "public_api_keys_supabase_user_id_fkey";
            columns: ["supabase_user_id"];
            isOneToOne: false;
            referencedRelation: "global_accounts";
            referencedColumns: ["id"];
          },
        ];
      };
      push_logs: {
        Row: {
          apns_id: string | null;
          body: string;
          campaign_id: string | null;
          error_message: string | null;
          fcm_message_id: string | null;
          id: string;
          org_id: string;
          payload: Json | null;
          platform: string;
          push_queue_id: string | null;
          sent_at: string;
          status: string;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          apns_id?: string | null;
          body: string;
          campaign_id?: string | null;
          error_message?: string | null;
          fcm_message_id?: string | null;
          id?: string;
          org_id: string;
          payload?: Json | null;
          platform: string;
          push_queue_id?: string | null;
          sent_at?: string;
          status: string;
          title: string;
          user_id: string;
        };
        Update: {
          apns_id?: string | null;
          body?: string;
          campaign_id?: string | null;
          error_message?: string | null;
          fcm_message_id?: string | null;
          id?: string;
          org_id?: string;
          payload?: Json | null;
          platform?: string;
          push_queue_id?: string | null;
          sent_at?: string;
          status?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      push_queue: {
        Row: {
          attempts: number;
          body: string;
          campaign_id: string | null;
          created_at: string;
          data: Json | null;
          id: string;
          last_error: string | null;
          max_attempts: number;
          org_id: string;
          platform: string;
          scheduled_at: string | null;
          sent_at: string | null;
          status: string;
          title: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          body: string;
          campaign_id?: string | null;
          created_at?: string;
          data?: Json | null;
          id?: string;
          last_error?: string | null;
          max_attempts?: number;
          org_id: string;
          platform: string;
          scheduled_at?: string | null;
          sent_at?: string | null;
          status?: string;
          title: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          attempts?: number;
          body?: string;
          campaign_id?: string | null;
          created_at?: string;
          data?: Json | null;
          id?: string;
          last_error?: string | null;
          max_attempts?: number;
          org_id?: string;
          platform?: string;
          scheduled_at?: string | null;
          sent_at?: string | null;
          status?: string;
          title?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_queue_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      push_settings: {
        Row: {
          created_at: string;
          org_id: string;
          push_enabled: boolean | null;
          quiet_hours_end: string | null;
          quiet_hours_start: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          org_id: string;
          push_enabled?: boolean | null;
          quiet_hours_end?: string | null;
          quiet_hours_start?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          org_id?: string;
          push_enabled?: boolean | null;
          quiet_hours_end?: string | null;
          quiet_hours_start?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_settings_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      rate_limits: {
        Row: {
          org_id: string;
          request_count: number;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          org_id: string;
          request_count?: number;
          window_start: string;
        };
        Update: {
          org_id?: string;
          request_count?: number;
          window_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rate_limits_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      referrals: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          referred_email: string;
          referred_name: string | null;
          referrer_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          referred_email: string;
          referred_name?: string | null;
          referrer_id: string;
          status?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          referred_email?: string;
          referred_name?: string | null;
          referrer_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "referrals_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey";
            columns: ["referrer_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      refresh_tokens: {
        Row: {
          client_id: string;
          created_at: string;
          expires_at: string;
          id: string;
          invalidated_at: string | null;
          org_id: string;
          parent_id: string | null;
          profile_id: string;
          token_hash: string;
          used_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          client_id: string;
          created_at?: string;
          expires_at: string;
          id?: string;
          invalidated_at?: string | null;
          org_id: string;
          parent_id?: string | null;
          profile_id: string;
          token_hash: string;
          used_at?: string | null;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          invalidated_at?: string | null;
          org_id?: string;
          parent_id?: string | null;
          profile_id?: string;
          token_hash?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "refresh_tokens_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "oauth_clients";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "refresh_tokens_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refresh_tokens_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "refresh_tokens";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refresh_tokens_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      refund_events: {
        Row: {
          amount: number;
          created_at: string;
          givebutter_refund_id: string;
          givebutter_transaction_id: string;
          id: string;
          linked_at: string | null;
          linked_by: string | null;
          method: string | null;
          org_id: string;
          payment_id: string | null;
          raw_payload: NonNullable<Json>;
          reason: string | null;
          refunded_at: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          givebutter_refund_id: string;
          givebutter_transaction_id: string;
          id?: string;
          linked_at?: string | null;
          linked_by?: string | null;
          method?: string | null;
          org_id: string;
          payment_id?: string | null;
          raw_payload: NonNullable<Json>;
          reason?: string | null;
          refunded_at: string;
          status?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          givebutter_refund_id?: string;
          givebutter_transaction_id?: string;
          id?: string;
          linked_at?: string | null;
          linked_by?: string | null;
          method?: string | null;
          org_id?: string;
          payment_id?: string | null;
          raw_payload?: NonNullable<Json>;
          reason?: string | null;
          refunded_at?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_linked_by_fkey";
            columns: ["linked_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "refund_events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_events_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
        ];
      };
      reminder_sends: {
        Row: {
          id: string;
          iso_week: string;
          org_id: string;
          profile_id: string;
          sent_at: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          iso_week: string;
          org_id: string;
          profile_id: string;
          sent_at?: string;
          type: string;
        };
        Update: {
          id?: string;
          iso_week?: string;
          org_id?: string;
          profile_id?: string;
          sent_at?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reminder_sends_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "reminder_sends_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      reminder_settings: {
        Row: {
          created_at: string;
          enabled: boolean;
          org_id: string;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          enabled?: boolean;
          org_id: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          enabled?: boolean;
          org_id?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reminder_settings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      sap_allocations: {
        Row: {
          created_at: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          total_allocated: number;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          total_allocated?: number;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          total_allocated?: number;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sap_allocations_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      sap_assignments: {
        Row: {
          arrival_date: string | null;
          created_at: string | null;
          id: string;
          license_plate: string | null;
          notes: string | null;
          org_id: string;
          sap_number: string | null;
          updated_at: string | null;
          user_id: string;
          vehicle_description: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          arrival_date?: string | null;
          created_at?: string | null;
          id?: string;
          license_plate?: string | null;
          notes?: string | null;
          org_id: string;
          sap_number?: string | null;
          updated_at?: string | null;
          user_id: string;
          vehicle_description?: string | null;
          year?: number;
        };
        Update: {
          arrival_date?: string | null;
          created_at?: string | null;
          id?: string;
          license_plate?: string | null;
          notes?: string | null;
          org_id?: string;
          sap_number?: string | null;
          updated_at?: string | null;
          user_id?: string;
          vehicle_description?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sap_assignments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "sap_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      sap_day_allocations: {
        Row: {
          access_date: string;
          created_at: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          slots_available: number;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          access_date: string;
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          slots_available?: number;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          access_date?: string;
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          slots_available?: number;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sap_day_allocations_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      scheduled_job_runs: {
        Row: {
          error: string | null;
          finished_at: string | null;
          id: string;
          invocation_id: string | null;
          job: string;
          lease_expires_at: string;
          started_at: string;
          stats: NonNullable<Json>;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          invocation_id?: string | null;
          job: string;
          lease_expires_at: string;
          started_at?: string;
          stats?: NonNullable<Json>;
          status?: string;
        };
        Update: {
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          invocation_id?: string | null;
          job?: string;
          lease_expires_at?: string;
          started_at?: string;
          stats?: NonNullable<Json>;
          status?: string;
        };
        Relationships: [];
      };
      scholarships: {
        Row: {
          created_at: string | null;
          discount_amount: number;
          discount_code_id: string | null;
          id: string;
          org_id: string;
          promo_code: string;
          reason: string | null;
          status: Database["public"]["Enums"]["scholarship_status"];
          updated_at: string | null;
          used_at: string | null;
          user_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          discount_amount: number;
          discount_code_id?: string | null;
          id?: string;
          org_id: string;
          promo_code: string;
          reason?: string | null;
          status?: Database["public"]["Enums"]["scholarship_status"];
          updated_at?: string | null;
          used_at?: string | null;
          user_id: string;
          year: number;
        };
        Update: {
          created_at?: string | null;
          discount_amount?: number;
          discount_code_id?: string | null;
          id?: string;
          org_id?: string;
          promo_code?: string;
          reason?: string | null;
          status?: Database["public"]["Enums"]["scholarship_status"];
          updated_at?: string | null;
          used_at?: string | null;
          user_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "scholarships_discount_code_id_fkey";
            columns: ["discount_code_id"];
            isOneToOne: false;
            referencedRelation: "discount_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scholarships_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "scholarships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      security_events: {
        Row: {
          client_id: string | null;
          created_at: string;
          event_type: string;
          id: string;
          metadata: Json | null;
          org_id: string;
          profile_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          client_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          metadata?: Json | null;
          org_id: string;
          profile_id?: string | null;
        };
        Update: {
          client_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          metadata?: Json | null;
          org_id?: string;
          profile_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "security_events_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "oauth_clients";
            referencedColumns: ["client_id"];
          },
          {
            foreignKeyName: "security_events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "security_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shelter_assignments: {
        Row: {
          created_at: string | null;
          id: string;
          invited_by: string | null;
          is_owner: boolean | null;
          org_id: string;
          shelter_id: string;
          status: string | null;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          invited_by?: string | null;
          is_owner?: boolean | null;
          org_id: string;
          shelter_id: string;
          status?: string | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          invited_by?: string | null;
          is_owner?: boolean | null;
          org_id?: string;
          shelter_id?: string;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shelter_assignments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_assignments_shelter_id_fkey";
            columns: ["shelter_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["shelter_id"];
          },
          {
            foreignKeyName: "shelter_assignments_shelter_id_fkey";
            columns: ["shelter_id"];
            isOneToOne: false;
            referencedRelation: "shelters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shelter_payer_requests: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          payer_id: string;
          requester_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          payer_id: string;
          requester_id: string;
          year: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          payer_id?: string;
          requester_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "shelter_payer_requests_camp_year_fk";
            columns: ["year", "org_id"];
            isOneToOne: false;
            referencedRelation: "camp_years";
            referencedColumns: ["year", "org_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelter_payer_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shelters: {
        Row: {
          created_at: string | null;
          id: string;
          map_x: number | null;
          map_y: number | null;
          max_occupants: number | null;
          name: string | null;
          needs_power: boolean | null;
          needs_pumping: boolean | null;
          org_id: string;
          owner_user_id: string | null;
          rv_amperage: number | null;
          rv_dues_payer_user_id: string | null;
          rv_length_ft: number | null;
          shelter_description: string | null;
          shelter_height_ft: number | null;
          shelter_length_ft: number | null;
          shelter_type: string;
          shelter_width_ft: number | null;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string;
          map_x?: number | null;
          map_y?: number | null;
          max_occupants?: number | null;
          name?: string | null;
          needs_power?: boolean | null;
          needs_pumping?: boolean | null;
          org_id: string;
          owner_user_id?: string | null;
          rv_amperage?: number | null;
          rv_dues_payer_user_id?: string | null;
          rv_length_ft?: number | null;
          shelter_description?: string | null;
          shelter_height_ft?: number | null;
          shelter_length_ft?: number | null;
          shelter_type: string;
          shelter_width_ft?: number | null;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          map_x?: number | null;
          map_y?: number | null;
          max_occupants?: number | null;
          name?: string | null;
          needs_power?: boolean | null;
          needs_pumping?: boolean | null;
          org_id?: string;
          owner_user_id?: string | null;
          rv_amperage?: number | null;
          rv_dues_payer_user_id?: string | null;
          rv_length_ft?: number | null;
          shelter_description?: string | null;
          shelter_height_ft?: number | null;
          shelter_length_ft?: number | null;
          shelter_type?: string;
          shelter_width_ft?: number | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "shelters_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shelters_rv_dues_payer_user_id_fkey";
            columns: ["rv_dues_payer_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shift_signups: {
        Row: {
          canceled_at: string | null;
          created_at: string | null;
          force_assigned: boolean | null;
          id: string;
          org_id: string;
          role: string | null;
          shift_id: string;
          signed_up_by_user_id: string | null;
          status: string | null;
          updated_at: string | null;
          user_id: string;
          waitlisted_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          canceled_at?: string | null;
          created_at?: string | null;
          force_assigned?: boolean | null;
          id?: string;
          org_id: string;
          role?: string | null;
          shift_id: string;
          signed_up_by_user_id?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id: string;
          waitlisted_at?: string | null;
        };
        Update: {
          canceled_at?: string | null;
          created_at?: string | null;
          force_assigned?: boolean | null;
          id?: string;
          org_id?: string;
          role?: string | null;
          shift_id?: string;
          signed_up_by_user_id?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string;
          waitlisted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shift_signups_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "shift_details";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["shift_id"];
          },
          {
            foreignKeyName: "shift_signups_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "shifts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["shift_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_signed_up_by_user_id_fkey";
            columns: ["signed_up_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shift_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      shift_types: {
        Row: {
          created_at: string | null;
          description: string | null;
          duration_hours: number | null;
          id: string;
          name: string;
          org_id: string;
          service_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name: string;
          org_id: string;
          service_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name?: string;
          org_id?: string;
          service_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shift_types_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shift_types_org_id_service_id_fkey";
            columns: ["org_id", "service_id"];
            isOneToOne: false;
            referencedRelation: "camp_services";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      shifts: {
        Row: {
          created_at: string | null;
          end_time: string | null;
          id: string;
          is_published: boolean | null;
          max_slots: number | null;
          notes: string | null;
          org_id: string;
          public_code: number | null;
          required_workers: number;
          shift_date: string;
          shift_type_id: string;
          start_time: string | null;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          end_time?: string | null;
          id?: string;
          is_published?: boolean | null;
          max_slots?: number | null;
          notes?: string | null;
          org_id: string;
          public_code?: number | null;
          required_workers?: number;
          shift_date: string;
          shift_type_id: string;
          start_time?: string | null;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          end_time?: string | null;
          id?: string;
          is_published?: boolean | null;
          max_slots?: number | null;
          notes?: string | null;
          org_id?: string;
          public_code?: number | null;
          required_workers?: number;
          shift_date?: string;
          shift_type_id?: string;
          start_time?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "shifts_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shifts_shift_type_id_fkey";
            columns: ["shift_type_id"];
            isOneToOne: false;
            referencedRelation: "shift_details";
            referencedColumns: ["shift_type_id"];
          },
          {
            foreignKeyName: "shifts_shift_type_id_fkey";
            columns: ["shift_type_id"];
            isOneToOne: false;
            referencedRelation: "shift_types";
            referencedColumns: ["id"];
          },
        ];
      };
      shopping_items: {
        Row: {
          assignee_id: string | null;
          completed_at: string | null;
          created_at: string;
          due_date: string | null;
          id: string;
          inventory_item_id: string | null;
          notes: string | null;
          org_id: string;
          quantity: number | null;
          status: string;
          store: string | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          title: string;
          unit_cost: number | null;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          assignee_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          due_date?: string | null;
          id?: string;
          inventory_item_id?: string | null;
          notes?: string | null;
          org_id: string;
          quantity?: number | null;
          status?: string;
          store?: string | null;
          team?: Database["public"]["Enums"]["task_team"] | null;
          title: string;
          unit_cost?: number | null;
          updated_at?: string;
          year?: number;
        };
        Update: {
          assignee_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          due_date?: string | null;
          id?: string;
          inventory_item_id?: string | null;
          notes?: string | null;
          org_id?: string;
          quantity?: number | null;
          status?: string;
          store?: string | null;
          team?: Database["public"]["Enums"]["task_team"] | null;
          title?: string;
          unit_cost?: number | null;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "shopping_items_inventory_item_id_fkey";
            columns: ["inventory_item_id"];
            isOneToOne: false;
            referencedRelation: "container_manifest";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopping_items_inventory_item_id_fkey";
            columns: ["inventory_item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopping_items_inventory_item_id_fkey";
            columns: ["inventory_item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_shopping_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopping_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      summer_camp_events: {
        Row: {
          airbnb_cost_per_person: number | null;
          available_nights: NonNullable<Json>;
          cost_per_night: number | null;
          created_at: string;
          description: string | null;
          details_markdown: string | null;
          directions_notes: string | null;
          directions_url: string | null;
          end_date: string;
          food_cost_per_person: number | null;
          group_chat_url: string | null;
          hero_image_url: string | null;
          id: string;
          is_active: boolean;
          itinerary: NonNullable<Json>;
          location: string | null;
          max_attendees: number | null;
          name: string;
          org_id: string;
          packing_list: NonNullable<Json>;
          registration_deadline: string | null;
          start_date: string;
          tagline: string | null;
          updated_at: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          airbnb_cost_per_person?: number | null;
          available_nights?: NonNullable<Json>;
          cost_per_night?: number | null;
          created_at?: string;
          description?: string | null;
          details_markdown?: string | null;
          directions_notes?: string | null;
          directions_url?: string | null;
          end_date: string;
          food_cost_per_person?: number | null;
          group_chat_url?: string | null;
          hero_image_url?: string | null;
          id?: string;
          is_active?: boolean;
          itinerary?: NonNullable<Json>;
          location?: string | null;
          max_attendees?: number | null;
          name: string;
          org_id: string;
          packing_list?: NonNullable<Json>;
          registration_deadline?: string | null;
          start_date: string;
          tagline?: string | null;
          updated_at?: string;
          year: number;
        };
        Update: {
          airbnb_cost_per_person?: number | null;
          available_nights?: NonNullable<Json>;
          cost_per_night?: number | null;
          created_at?: string;
          description?: string | null;
          details_markdown?: string | null;
          directions_notes?: string | null;
          directions_url?: string | null;
          end_date?: string;
          food_cost_per_person?: number | null;
          group_chat_url?: string | null;
          hero_image_url?: string | null;
          id?: string;
          is_active?: boolean;
          itinerary?: NonNullable<Json>;
          location?: string | null;
          max_attendees?: number | null;
          name?: string;
          org_id?: string;
          packing_list?: NonNullable<Json>;
          registration_deadline?: string | null;
          start_date?: string;
          tagline?: string | null;
          updated_at?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "summer_camp_events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      summer_camp_rsvps: {
        Row: {
          amount_paid: number;
          created_at: string;
          dietary_restrictions: string | null;
          event_id: string;
          id: string;
          is_day_trip_only: boolean;
          nights_attending: NonNullable<Json>;
          notes: string | null;
          org_id: string;
          owes_food: boolean;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_paid?: number;
          created_at?: string;
          dietary_restrictions?: string | null;
          event_id: string;
          id?: string;
          is_day_trip_only?: boolean;
          nights_attending?: NonNullable<Json>;
          notes?: string | null;
          org_id: string;
          owes_food?: boolean;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          amount_paid?: number;
          created_at?: string;
          dietary_restrictions?: string | null;
          event_id?: string;
          id?: string;
          is_day_trip_only?: boolean;
          nights_attending?: NonNullable<Json>;
          notes?: string | null;
          org_id?: string;
          owes_food?: boolean;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "summer_camp_rsvps_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "summer_camp_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_rsvps_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      suppressed_addresses: {
        Row: {
          address: string;
          id: string;
          org_id: string;
          reason: string;
          source_email_id: string | null;
          suppressed_at: string;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          id?: string;
          org_id: string;
          reason?: string;
          source_email_id?: string | null;
          suppressed_at?: string;
        };
        Update: {
          address?: string;
          id?: string;
          org_id?: string;
          reason?: string;
          source_email_id?: string | null;
          suppressed_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "suppressed_addresses_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "suppressed_addresses_source_email_id_fkey";
            columns: ["source_email_id"];
            isOneToOne: false;
            referencedRelation: "email_logs";
            referencedColumns: ["id"];
          },
        ];
      };
      task_comments: {
        Row: {
          content: string;
          created_at: string | null;
          id: string;
          org_id: string;
          task_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          created_at?: string | null;
          id?: string;
          org_id: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          content?: string;
          created_at?: string | null;
          id?: string;
          org_id?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_comments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "build_week_tasks_by_day";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "mob_required_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "overdue_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "task_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      tasks: {
        Row: {
          assignee_id: string | null;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string | null;
          dependencies: string[] | null;
          description: string | null;
          due_date: string | null;
          estimated_duration_hours: number | null;
          id: string;
          is_safety_critical: boolean | null;
          min_people_required: number | null;
          needs_followup: boolean;
          notes: string | null;
          org_id: string;
          parent_task_id: string | null;
          phase: Database["public"]["Enums"]["task_phase"];
          priority: Database["public"]["Enums"]["task_priority"];
          resolution: string | null;
          service_id: string | null;
          sort_order: number | null;
          start_date: string | null;
          status: Database["public"]["Enums"]["task_status"];
          team: Database["public"]["Enums"]["task_team"];
          title: string;
          updated_at: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          assignee_id?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string | null;
          dependencies?: string[] | null;
          description?: string | null;
          due_date?: string | null;
          estimated_duration_hours?: number | null;
          id?: string;
          is_safety_critical?: boolean | null;
          min_people_required?: number | null;
          needs_followup?: boolean;
          notes?: string | null;
          org_id: string;
          parent_task_id?: string | null;
          phase?: Database["public"]["Enums"]["task_phase"];
          priority?: Database["public"]["Enums"]["task_priority"];
          resolution?: string | null;
          service_id?: string | null;
          sort_order?: number | null;
          start_date?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          team?: Database["public"]["Enums"]["task_team"];
          title: string;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          assignee_id?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string | null;
          dependencies?: string[] | null;
          description?: string | null;
          due_date?: string | null;
          estimated_duration_hours?: number | null;
          id?: string;
          is_safety_critical?: boolean | null;
          min_people_required?: number | null;
          needs_followup?: boolean;
          notes?: string | null;
          org_id?: string;
          parent_task_id?: string | null;
          phase?: Database["public"]["Enums"]["task_phase"];
          priority?: Database["public"]["Enums"]["task_priority"];
          resolution?: string | null;
          service_id?: string | null;
          sort_order?: number | null;
          start_date?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          team?: Database["public"]["Enums"]["task_team"];
          title?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_org_id_service_id_fkey";
            columns: ["org_id", "service_id"];
            isOneToOne: false;
            referencedRelation: "camp_services";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "tasks_parent_task_id_fkey";
            columns: ["parent_task_id"];
            isOneToOne: false;
            referencedRelation: "build_week_tasks_by_day";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_parent_task_id_fkey";
            columns: ["parent_task_id"];
            isOneToOne: false;
            referencedRelation: "mob_required_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_parent_task_id_fkey";
            columns: ["parent_task_id"];
            isOneToOne: false;
            referencedRelation: "overdue_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_parent_task_id_fkey";
            columns: ["parent_task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      transaction_reconciliation_skipped: {
        Row: {
          alert_sent: boolean;
          first_seen_at: string;
          last_seen_at: string;
          marker_key: string;
          org_id: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          alert_sent?: boolean;
          first_seen_at?: string;
          last_seen_at?: string;
          marker_key: string;
          org_id: string;
          reason: string;
        };
        Update: {
          alert_sent?: boolean;
          first_seen_at?: string;
          last_seen_at?: string;
          marker_key?: string;
          org_id?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transaction_reconciliation_skipped_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      vendor_payments: {
        Row: {
          amount: number;
          created_at: string | null;
          description: string | null;
          due_date: string | null;
          id: string;
          invoice_url: string | null;
          notes: string | null;
          org_id: string;
          paid_date: string | null;
          status: Database["public"]["Enums"]["payment_status"];
          updated_at: string | null;
          vendor_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string | null;
          description?: string | null;
          due_date?: string | null;
          id?: string;
          invoice_url?: string | null;
          notes?: string | null;
          org_id: string;
          paid_date?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string | null;
          vendor_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          description?: string | null;
          due_date?: string | null;
          id?: string;
          invoice_url?: string | null;
          notes?: string | null;
          org_id?: string;
          paid_date?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string | null;
          vendor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vendor_payments_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vendor_payments_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendor_payment_summary";
            referencedColumns: ["vendor_id"];
          },
          {
            foreignKeyName: "vendor_payments_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      vendor_quotes: {
        Row: {
          created_at: string | null;
          deadline: string | null;
          email_sent_at: string | null;
          estimate_received: boolean | null;
          id: string;
          notes: string | null;
          org_id: string;
          prior_year_amount: number | null;
          quote_amount: number | null;
          vendor_id: string;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          deadline?: string | null;
          email_sent_at?: string | null;
          estimate_received?: boolean | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          prior_year_amount?: number | null;
          quote_amount?: number | null;
          vendor_id: string;
          year: number;
        };
        Update: {
          created_at?: string | null;
          deadline?: string | null;
          email_sent_at?: string | null;
          estimate_received?: boolean | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          prior_year_amount?: number | null;
          quote_amount?: number | null;
          vendor_id?: string;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "vendor_quotes_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vendor_quotes_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendor_payment_summary";
            referencedColumns: ["vendor_id"];
          },
          {
            foreignKeyName: "vendor_quotes_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      vendors: {
        Row: {
          contact_email: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          contract_url: string | null;
          created_at: string | null;
          id: string;
          name: string;
          notes: string | null;
          on_playa_address: string | null;
          org_id: string;
          service_type: Database["public"]["Enums"]["vendor_service_type"];
          updated_at: string | null;
          vendor_type: string | null;
          website: string | null;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          contact_email?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contract_url?: string | null;
          created_at?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          on_playa_address?: string | null;
          org_id: string;
          service_type?: Database["public"]["Enums"]["vendor_service_type"];
          updated_at?: string | null;
          vendor_type?: string | null;
          website?: string | null;
          year?: number;
        };
        Update: {
          contact_email?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contract_url?: string | null;
          created_at?: string | null;
          id?: string;
          name?: string;
          notes?: string | null;
          on_playa_address?: string | null;
          org_id?: string;
          service_type?: Database["public"]["Enums"]["vendor_service_type"];
          updated_at?: string | null;
          vendor_type?: string | null;
          website?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "vendors_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      waiver_templates: {
        Row: {
          category: string;
          content: NonNullable<Json>;
          created_at: string;
          description: string | null;
          id: string;
          is_system: boolean;
          name: string;
          org_id: string | null;
          slug: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          content: NonNullable<Json>;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system?: boolean;
          name: string;
          org_id?: string | null;
          slug: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          content?: NonNullable<Json>;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system?: boolean;
          name?: string;
          org_id?: string | null;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "waiver_templates_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      webhook_logs: {
        Row: {
          created_at: string | null;
          error_message: string | null;
          event_type: string;
          id: string;
          org_id: string;
          payload: NonNullable<Json>;
          processed_at: string | null;
          processing_status: string | null;
          provider: string;
          provider_event_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          error_message?: string | null;
          event_type: string;
          id?: string;
          org_id: string;
          payload: NonNullable<Json>;
          processed_at?: string | null;
          processing_status?: string | null;
          provider: string;
          provider_event_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          error_message?: string | null;
          event_type?: string;
          id?: string;
          org_id?: string;
          payload?: NonNullable<Json>;
          processed_at?: string | null;
          processing_status?: string | null;
          provider?: string;
          provider_event_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "webhook_logs_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      bike_fleet_availability: {
        Row: {
          available_count: number | null;
          daily_rate: number | null;
          deposit_amount: number | null;
          fleet_count: number | null;
          member_stored_count: number | null;
          org_id: string | null;
          type_id: string | null;
          type_name: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "bike_types_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      budget_summary: {
        Row: {
          category: Database["public"]["Enums"]["budget_category"] | null;
          org_id: string | null;
          total_actual: number | null;
          total_estimated: number | null;
          variance: number | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "budget_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      budget_totals: {
        Row: {
          org_id: string | null;
          remaining: number | null;
          total_budget: number | null;
          total_spent: number | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "budget_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      build_week_headcount: {
        Row: {
          confirmed_build_week: number | null;
          has_build_arrival: number | null;
          org_id: string | null;
          sap_count: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "member_camp_years_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      build_week_tasks_by_day: {
        Row: {
          assignee_id: string | null;
          assignee_name: string | null;
          build_day_number: number | null;
          day_name: string | null;
          description: string | null;
          due_date: string | null;
          id: string | null;
          is_safety_critical: boolean | null;
          min_people_required: number | null;
          needs_followup: boolean | null;
          notes: string | null;
          org_id: string | null;
          priority: Database["public"]["Enums"]["task_priority"] | null;
          sort_order: number | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          title: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      container_manifest: {
        Row: {
          condition_status: Database["public"]["Enums"]["inventory_condition"] | null;
          id: string | null;
          load_instruction: string | null;
          load_last: boolean | null;
          location: string | null;
          name: string | null;
          org_id: string | null;
          packing_priority: number | null;
          quantity_on_hand: number | null;
          usage_category: Database["public"]["Enums"]["inventory_usage_category"] | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "inventory_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      daily_headcount: {
        Row: {
          dairy_free: number | null;
          date_value: string | null;
          gluten_free: number | null;
          nut_allergies: number | null;
          org_id: string | null;
          other_restrictions: number | null;
          projected_present: number | null;
          total_present: number | null;
          unknown_dates: number | null;
          vegans: number | null;
          vegetarians: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      dues_summary: {
        Row: {
          display_name: string | null;
          dues_type: string | null;
          member_count: number | null;
          org_id: string | null;
          payment_count: number | null;
          tier_price: number | null;
          total_collected: number | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      email_broadcast_stats: {
        Row: {
          bounced: number | null;
          click_rate: number | null;
          clicked: number | null;
          delivered: number | null;
          id: string | null;
          open_rate: number | null;
          opened: number | null;
          recipient_count: number | null;
          sent_at: string | null;
          subject: string | null;
          total_sent: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      hypopg_hidden_indexes: {
        Row: {
          am_name: unknown;
          index_name: unknown;
          indexrelid: unknown;
          is_hypo: boolean | null;
          schema_name: unknown;
          table_name: unknown;
        };
        ComputedFields: never;
        Relationships: [];
      };
      hypopg_list_indexes: {
        Row: {
          am_name: unknown;
          index_name: string | null;
          indexrelid: unknown;
          schema_name: unknown;
          table_name: unknown;
        };
        ComputedFields: never;
        Relationships: [];
      };
      interviewer_workload: {
        Row: {
          completed_interviews: number | null;
          interviewer_id: string | null;
          interviewer_name: string | null;
          last_assigned_at: string | null;
          org_id: string | null;
          pending_interviews: number | null;
          total_assigned: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_by_category: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"] | null;
          item_count: number | null;
          items_to_purchase: number | null;
          org_id: string | null;
          total_items: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "inventory_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_by_location: {
        Row: {
          item_count: number | null;
          location: string | null;
          org_id: string | null;
          total_items: number | null;
          total_value: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "inventory_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_shopping_list: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"] | null;
          estimated_cost: number | null;
          id: string | null;
          last_audited_at: string | null;
          last_audited_by: string | null;
          location: string | null;
          name: string | null;
          notes: string | null;
          org_id: string | null;
          purchase_url: string | null;
          quantity_needed: number | null;
          quantity_on_hand: number | null;
          quantity_to_buy: number | null;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_audit_logs_audited_by_fkey";
            columns: ["last_audited_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "inventory_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      kitchen_allergy_alerts: {
        Row: {
          date: string | null;
          dietary_restrictions: string[] | null;
          epipen_count: number | null;
          org_id: string | null;
          total_with_restrictions: number | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      kitchen_ingredient_needs: {
        Row: {
          date: string | null;
          description: string | null;
          headcount: number | null;
          meal_type: string | null;
          menu_item: string | null;
          org_id: string | null;
          per_capita_quantity: number | null;
          quantity_needed: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "menu_items_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      liability_alerts: {
        Row: {
          arrival_date: string | null;
          days_until_arrival: number | null;
          email: string | null;
          name: string | null;
          phone: string | null;
          unsigned_documents: string[] | null;
          urgency: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      member_current_year: {
        Row: {
          admin_notification_prefs: Json | null;
          admin_roles: string[] | null;
          arrival_date: string | null;
          arrival_time: string | null;
          attendance_response: string | null;
          bike_rental_interest: boolean | null;
          bike_type_preference: string | null;
          bio: string | null;
          birthday: string | null;
          build_arrival_date: string | null;
          burner_air_arrival_date: string | null;
          burner_air_arrival_time: string | null;
          burner_air_departure_date: string | null;
          burner_air_departure_time: string | null;
          burner_bus_arrival_date: string | null;
          burner_bus_arrival_time: string | null;
          burner_bus_departure_date: string | null;
          burner_bus_departure_time: string | null;
          burning_man_before: boolean | null;
          camp_year: number | null;
          container_item_count: number | null;
          container_service: string | null;
          container_shipping_notes: string | null;
          cook_or_clean_preference: string | null;
          created_at: string | null;
          departure_date: string | null;
          departure_time: string | null;
          departure_transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          dietary_restrictions: string[] | null;
          directory_name_display: string | null;
          email: string | null;
          email_marketing_opt_in: boolean | null;
          emergency_contact: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emergency_contact_relationship: string | null;
          first_name: string | null;
          has_epipen: boolean | null;
          has_will_call_ticket: boolean | null;
          home_city: string | null;
          id: string | null;
          invited_at: string | null;
          is_747_alumni: boolean | null;
          is_attending_this_year: boolean | null;
          is_build_week: boolean | null;
          is_developer: boolean | null;
          is_strike: boolean | null;
          last_name: string | null;
          marketing_opt_in_at: string | null;
          marketing_opt_out_at: string | null;
          meownual_acknowledged_at: string | null;
          name: string | null;
          other_allergies: string | null;
          phone: string | null;
          playa_name: string | null;
          private_plane_arrival_date: string | null;
          private_plane_arrival_time: string | null;
          private_plane_departure_date: string | null;
          private_plane_departure_time: string | null;
          profile_photo_path: string | null;
          push_notification_prefs: Json | null;
          referral_code: string | null;
          referred_by_user_id: string | null;
          role: string | null;
          selected_dues_tier: string | null;
          shift_capabilities: string[] | null;
          show_socials_in_directory: boolean | null;
          sms_opt_in: boolean | null;
          social_media: Json | null;
          status: string | null;
          team_interests: string[] | null;
          ticket_confirmation_number: string | null;
          ticket_notes: string | null;
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          tshirt_size: string | null;
          updated_at: string | null;
          wants_bike_rental: boolean | null;
          whatsapp_joined_at: string | null;
          whatsapp_opt_in: boolean | null;
          year_joined: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "profiles_referred_by_user_id_fkey";
            columns: ["referred_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      member_dues_status: {
        Row: {
          attendance_response: string | null;
          email: string | null;
          has_logged_in: boolean | null;
          has_paid_base_dues: boolean | null;
          has_paid_rv_dues: boolean | null;
          member_status: string | null;
          name: string | null;
          org_id: string | null;
          owns_rv_shelter: boolean | null;
          rv_amperage: number | null;
          rv_type: string | null;
          total_donations: number | null;
          total_paid: number | null;
          user_id: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      member_stored_bikes: {
        Row: {
          bike_id: string | null;
          bike_type: string | null;
          id: string | null;
          notes: string | null;
          owner_name: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      mob_required_tasks: {
        Row: {
          assignee_id: string | null;
          assignee_name: string | null;
          completed_at: string | null;
          completed_by: string | null;
          coordination_level: string | null;
          created_at: string | null;
          dependencies: string[] | null;
          description: string | null;
          due_date: string | null;
          estimated_duration_hours: number | null;
          id: string | null;
          is_safety_critical: boolean | null;
          min_people_required: number | null;
          notes: string | null;
          phase: Database["public"]["Enums"]["task_phase"] | null;
          priority: Database["public"]["Enums"]["task_priority"] | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          title: string | null;
          updated_at: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      overdue_tasks: {
        Row: {
          assignee_id: string | null;
          assignee_name: string | null;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string | null;
          dependencies: string[] | null;
          description: string | null;
          due_date: string | null;
          estimated_duration_hours: number | null;
          id: string | null;
          is_safety_critical: boolean | null;
          min_people_required: number | null;
          notes: string | null;
          phase: Database["public"]["Enums"]["task_phase"] | null;
          priority: Database["public"]["Enums"]["task_priority"] | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          title: string | null;
          updated_at: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      pg_stat_statements: {
        Row: {
          calls: number | null;
          dbid: unknown;
          jit_deform_count: number | null;
          jit_deform_time: number | null;
          jit_emission_count: number | null;
          jit_emission_time: number | null;
          jit_functions: number | null;
          jit_generation_time: number | null;
          jit_inlining_count: number | null;
          jit_inlining_time: number | null;
          jit_optimization_count: number | null;
          jit_optimization_time: number | null;
          local_blk_read_time: number | null;
          local_blk_write_time: number | null;
          local_blks_dirtied: number | null;
          local_blks_hit: number | null;
          local_blks_read: number | null;
          local_blks_written: number | null;
          max_exec_time: number | null;
          max_plan_time: number | null;
          mean_exec_time: number | null;
          mean_plan_time: number | null;
          min_exec_time: number | null;
          min_plan_time: number | null;
          minmax_stats_since: string | null;
          plans: number | null;
          query: string | null;
          queryid: number | null;
          rows: number | null;
          shared_blk_read_time: number | null;
          shared_blk_write_time: number | null;
          shared_blks_dirtied: number | null;
          shared_blks_hit: number | null;
          shared_blks_read: number | null;
          shared_blks_written: number | null;
          stats_since: string | null;
          stddev_exec_time: number | null;
          stddev_plan_time: number | null;
          temp_blk_read_time: number | null;
          temp_blk_write_time: number | null;
          temp_blks_read: number | null;
          temp_blks_written: number | null;
          toplevel: boolean | null;
          total_exec_time: number | null;
          total_plan_time: number | null;
          userid: unknown;
          wal_bytes: number | null;
          wal_fpi: number | null;
          wal_records: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      pg_stat_statements_info: {
        Row: {
          dealloc: number | null;
          stats_reset: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      rv_amperage_totals: {
        Row: {
          amperage: string | null;
          org_id: string | null;
          rv_count: number | null;
          total_length_ft: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "shelters_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      sap_summary: {
        Row: {
          assigned_count: number | null;
          assignments: Json[] | null;
          remaining: number | null;
          total_allocated: number | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      shelter_occupancy: {
        Row: {
          max_occupants: number | null;
          members: string[] | null;
          occupant_count: number | null;
          org_id: string | null;
          owner_id: string | null;
          owner_name: string | null;
          rv_amperage: number | null;
          shelter_id: string | null;
          shelter_name: string | null;
          shelter_type: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "shelters_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      shelter_type_distribution: {
        Row: {
          current_occupants: number | null;
          org_id: string | null;
          shelter_count: number | null;
          shelter_type: string | null;
          total_capacity: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "shelters_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      shift_details: {
        Row: {
          available_slots: number | null;
          current_signups: number | null;
          duration_hours: number | null;
          end_time: string | null;
          id: string | null;
          max_slots: number | null;
          notes: string | null;
          shift_date: string | null;
          shift_type_description: string | null;
          shift_type_id: string | null;
          shift_type_name: string | null;
          start_time: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      shift_eligibility_pool: {
        Row: {
          is_eligible: boolean | null;
          member_name: string | null;
          profile_id: string | null;
          shift_date: string | null;
          shift_id: string | null;
          shift_type: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      shift_gap_members: {
        Row: {
          arrival_date: string | null;
          days_attending: number | null;
          departure_date: string | null;
          email: string | null;
          name: string | null;
          phone: string | null;
          shift_count: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      strike_crew_headcount: {
        Row: {
          org_id: string | null;
          strike_crew_count: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "member_camp_years_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      task_tree: {
        Row: {
          child_count: number | null;
          completed_child_count: number | null;
          depth: number | null;
          due_date: string | null;
          id: string | null;
          needs_followup: boolean | null;
          parent_task_id: string | null;
          parent_title: string | null;
          path: string[] | null;
          phase: Database["public"]["Enums"]["task_phase"] | null;
          priority: Database["public"]["Enums"]["task_priority"] | null;
          sort_order: number | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          title: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      tasks_by_phase: {
        Row: {
          completed_count: number | null;
          completed_hours: number | null;
          org_id: string | null;
          phase: Database["public"]["Enums"]["task_phase"] | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          task_count: number | null;
          total_hours: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "tasks_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks_by_team: {
        Row: {
          cancelled: number | null;
          completed: number | null;
          open: number | null;
          org_id: string | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          total_hours: number | null;
          total_tasks: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "tasks_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticket_gaps: {
        Row: {
          application_status: string | null;
          email: string | null;
          member_status: string | null;
          name: string | null;
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      tshirt_size_totals: {
        Row: {
          count: number | null;
          org_id: string | null;
          size: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "member_camp_years_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      user_payment_breakdown: {
        Row: {
          addon_dues_owed: number | null;
          base_dues_owed: number | null;
          base_dues_paid: number | null;
          donations_paid: number | null;
          email: string | null;
          name: string | null;
          org_id: string | null;
          rv_dues_paid: number | null;
          user_id: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      user_payment_status: {
        Row: {
          amount_owed: number | null;
          amount_paid: number | null;
          balance: number | null;
          email: string | null;
          name: string | null;
          org_id: string | null;
          payment_status: string | null;
          user_id: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      user_shift_eligibility: {
        Row: {
          is_build_week_shift: boolean | null;
          is_eligible: boolean | null;
          shift_date: string | null;
          shift_id: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      vendor_payment_summary: {
        Row: {
          outstanding_amount: number | null;
          overdue_count: number | null;
          paid_amount: number | null;
          paid_count: number | null;
          pending_count: number | null;
          service_type: Database["public"]["Enums"]["vendor_service_type"] | null;
          total_amount: number | null;
          total_payments: number | null;
          vendor_id: string | null;
          vendor_name: string | null;
          vendor_type: string | null;
          year: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      is_broadcast_preparation_enabled: { Args: Record<PropertyKey, never>; Returns: boolean };

      get_broadcast_job_dispatch_config: { Args: Record<PropertyKey, never>; Returns: Json };

      _bm_safe_timestamptz: { Args: { p: string }; Returns: string };
      _invoke_queue_worker: { Args: { queue_name: string }; Returns: undefined };
      _invoke_scheduled_job: { Args: { p_job: string }; Returns: undefined };
      _invoke_ses_events: { Args: Record<PropertyKey, never>; Returns: undefined };
      apply_givebutter_refund: { Args: { org_id: string; transaction_id: string }; Returns: Json };
      apply_ses_event: {
        Args: {
          p_bounce_type: string;
          p_bounced_at: string;
          p_complained_at: string;
          p_delivered_at: string;
          p_message_id: string;
          p_priority: number;
          p_recipients: string[];
          p_status: string;
          p_suppress: boolean;
        };
        Returns: boolean;
      };
      bm_embedding_candidates: {
        Args: { p_embedding_model: string; p_limit?: number; p_resource: string; p_year: number };
        Returns: {
          content: string;
          content_hash: string;
          uid: string;
          year: number;
        }[];
      };
      bm_has_embedding: { Args: { p_resource: string; p_uid: string; p_year: number }; Returns: boolean };
      bm_similar_items: {
        Args: { p_limit?: number; p_resource: string; p_seed_uid: string; p_year: number };
        Returns: {
          score: number;
          uid: string;
        }[];
      };
      cron_application_audit: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_bm_embedding_alerts: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_bm_sync_alerts: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_draft_cleanup: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_email_retry: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_givebutter_catalog_sync: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_givebutter_reconciliation: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_givebutter_tier_drift_check: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_givebutter_webhook_activities: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_google_token_health: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_kitchen_briefing: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_member_reminders: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_profile_photo_sweep: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_rate_limits_cleanup: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_scheduled_job_alerts: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_stale_bookings: { Args: Record<PropertyKey, never>; Returns: undefined };
      cron_webhook_alerts: { Args: Record<PropertyKey, never>; Returns: undefined };
      current_clerk_user_id: { Args: Record<PropertyKey, never>; Returns: string };
      current_is_org_admin: { Args: { p_org_id: string }; Returns: boolean };
      current_org_id: { Args: Record<PropertyKey, never>; Returns: string };
      current_profile_id: { Args: Record<PropertyKey, never>; Returns: string };
      current_profile_ids_in_org: { Args: { p_org_id: string }; Returns: string[] };
      current_supabase_user_id: { Args: Record<PropertyKey, never>; Returns: string };
      custom_access_token_hook: { Args: { event: Json }; Returns: Json };
      daitch_mokotoff: { Args: { "": string }; Returns: string[] };
      default_event_bounds: {
        Args: { p_year: number };
        Returns: {
          event_end: string;
          event_start: string;
        }[];
      };
      dmetaphone: { Args: { "": string }; Returns: string };
      dmetaphone_alt: { Args: { "": string }; Returns: string };
      enqueue_bm_embedding_job: { Args: { p_resource: string; p_year: number }; Returns: undefined };
      enqueue_bm_sync_jobs: { Args: { p_year?: number }; Returns: undefined };
      find_potential_member_duplicates: {
        Args: { p_org_id: string };
        Returns: {
          distance: number;
          name_a: string;
          name_b: string;
          profile_id_a: string;
          profile_id_b: string;
        }[];
      };
      get_admin_google_refresh_token: { Args: { p_user_id: string }; Returns: string };
      get_amount_owed: { Args: { p_user_id: string; p_year: number }; Returns: number };
      get_amount_paid: { Args: { p_user_id: string; p_year: number }; Returns: number };
      get_auth_metadata: {
        Args: { user_ids: string[] };
        Returns: {
          last_sign_in_at: string;
          provider: string;
          user_id: string;
        }[];
      };
      get_givebutter_api_key: { Args: { p_org_id: string }; Returns: string };
      get_givebutter_webhook_secret: { Args: { p_org_id: string }; Returns: string };
      get_next_interviewer: { Args: Record<PropertyKey, never>; Returns: string };
      get_org_secret: { Args: { p_org_id: string; p_provider: string }; Returns: string };
      get_payment_status: { Args: { p_user_id: string; p_year: number }; Returns: string };
      has_user_logged_in: { Args: { uid: string }; Returns: boolean };
      hypopg: { Args: Record<PropertyKey, never>; Returns: Record<string, unknown>[] };
      hypopg_create_index: { Args: { sql_order: string }; Returns: Record<string, unknown>[] };
      hypopg_drop_index: { Args: { indexid: unknown }; Returns: boolean };
      hypopg_get_indexdef: { Args: { indexid: unknown }; Returns: string };
      hypopg_hidden_indexes: {
        Args: Record<PropertyKey, never>;
        Returns: {
          indexid: unknown;
        }[];
      };
      hypopg_hide_index: { Args: { indexid: unknown }; Returns: boolean };
      hypopg_relation_size: { Args: { indexid: unknown }; Returns: number };
      hypopg_reset: { Args: Record<PropertyKey, never>; Returns: undefined };
      hypopg_reset_index: { Args: Record<PropertyKey, never>; Returns: undefined };
      hypopg_unhide_all_indexes: { Args: Record<PropertyKey, never>; Returns: undefined };
      hypopg_unhide_index: { Args: { indexid: unknown }; Returns: boolean };
      id_decode: { Args: { "": string }; Returns: number[] };
      id_decode_once: { Args: { "": string }; Returns: number };
      immutable_unaccent: { Args: { "": string }; Returns: string };
      index_advisor: {
        Args: { query: string };
        Returns: {
          errors: string[];
          index_statements: string[];
          startup_cost_after: Json;
          startup_cost_before: Json;
          total_cost_after: Json;
          total_cost_before: Json;
        }[];
      };
      is_camp_headcount_profile_role: { Args: { role: string }; Returns: boolean };
      json_matches_schema: { Args: { instance: Json; schema: Json }; Returns: boolean };
      jsonb_matches_schema: { Args: { instance: Json; schema: Json }; Returns: boolean };
      jsonschema_is_valid: { Args: { schema: Json }; Returns: boolean };
      jsonschema_validation_errors: { Args: { instance: Json; schema: Json }; Returns: string[] };
      is_valid_event_timezone: { Args: { p_timezone: string }; Returns: boolean };
      org_event_bounds: {
        Args: { p_org_id: string; p_year: number };
        Returns: {
          event_end: string;
          event_start: string;
        }[];
      };
      pgmq_delete: { Args: { msg_id: number; queue_name: string }; Returns: boolean };
      pgmq_metrics: {
        Args: { queue_name: string };
        Returns: {
          newest_msg_age_sec: number;
          oldest_msg_age_sec: number;
          queue_length: number;
          queue_name: string;
          queue_visible_length: number;
          scrape_time: string;
          total_messages: number;
        }[];
      };
      pgmq_metrics_all: {
        Args: Record<PropertyKey, never>;
        Returns: {
          newest_msg_age_sec: number;
          oldest_msg_age_sec: number;
          queue_length: number;
          queue_name: string;
          queue_visible_length: number;
          scrape_time: string;
          total_messages: number;
        }[];
      };
      pgmq_move_to_dlq: {
        Args: { msg_id: number; queue_name: string; reason: string; retry_count: number };
        Returns: boolean;
      };
      pgmq_read: {
        Args: { qty: number; queue_name: string; vt: number };
        Returns: Database["pgmq"]["CompositeTypes"]["message_record"][];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      pgmq_send: { Args: { message: Json; queue_name: string }; Returns: number[] };
      playaos_id_decode: { Args: { p_hash: string }; Returns: number };
      playaos_id_encode: { Args: { p_id: number }; Returns: string };
      process_analytics_queue: { Args: Record<PropertyKey, never>; Returns: undefined };
      rebuild_bm_occurrences: { Args: { p_year: number }; Returns: number };
      rollover_year: { Args: { p_from_year: number; p_org_id: string; p_to_year: number }; Returns: undefined };
      search_bm_hybrid: {
        Args: {
          p_embedding_model: string;
          p_query: string;
          p_query_embedding: string;
          p_resource: string;
          p_year: number;
        };
        Returns: {
          score: number;
          uid: string;
          year: number;
        }[];
      };
      seed_default_inventory_locations: { Args: { p_org_id: string }; Returns: undefined };
      set_admin_google_tokens: {
        Args: { p_access_token: string; p_refresh_token: string; p_token_expires_at: string; p_user_id: string };
        Returns: undefined;
      };
      show_limit: { Args: Record<PropertyKey, never>; Returns: number };
      show_trgm: { Args: { "": string }; Returns: string[] };
      soundex: { Args: { "": string }; Returns: string };
      summer_camp_event_in_org: { Args: { p_event_id: string; p_org_id: string }; Returns: boolean };
      summer_camp_event_open_in_org: { Args: { p_event_id: string; p_org_id: string }; Returns: boolean };
      text_soundex: { Args: { "": string }; Returns: string };
      transfer_auth_identities: { Args: { source_user_id: string; target_user_id: string }; Returns: number };
      unaccent: { Args: { "": string }; Returns: string };
    };
    Enums: {
      app_role: "applicant" | "member" | "admin" | "super_admin";
      bike_ownership: "camp_owned" | "member_stored";
      budget_category:
        | "infrastructure"
        | "kitchen"
        | "entertainment"
        | "sanitation"
        | "power"
        | "water"
        | "supplies"
        | "transportation"
        | "contingency"
        | "other";
      dues_type:
        | "base_dues"
        | "rv_30amp"
        | "rv_50amp"
        | "donation"
        | "other"
        | "standard_dues"
        | "supporter_dues"
        | "patron_dues"
        | "tier_dues";
      email_failure_class: "transient" | "permanent_invalid" | "permanent_complaint" | "permanent_suppressed";
      email_retry_status:
        | "pending"
        | "in_progress"
        | "delivered"
        | "soft_bounced"
        | "hard_bounced"
        | "complained"
        | "suppressed"
        | "dead";
      inventory_category:
        | "infrastructure"
        | "kitchen"
        | "power"
        | "water"
        | "swag"
        | "tools"
        | "safety"
        | "decor"
        | "other";
      inventory_condition: "functional" | "needs_repair" | "inaccurate" | "broken";
      inventory_usage_category: "general" | "external_gifts" | "medical" | "restricted" | "consumable";
      payment_status: "pending" | "paid" | "overdue" | "cancelled";
      scholarship_status: "assigned" | "used" | "expired";
      task_phase: "pre_event" | "build_week" | "burn_week" | "strike";
      task_priority: "low" | "medium" | "high" | "urgent";
      task_status: "open" | "completed" | "cancelled";
      task_team:
        | "infrastructure"
        | "kitchen"
        | "power"
        | "water"
        | "entertainment"
        | "logistics"
        | "placement"
        | "general"
        | "lounge";
      ticket_status: "have_ticket" | "need_ticket" | "step_enrolled" | "low_income_approved";
      transport_mode: "personal_vehicle" | "rv" | "burner_bus" | "rideshare" | "other" | "burner_air" | "private_plane";
      vehicle_pass_status: "need_pass" | "have_pass" | "not_needed";
      vendor_service_type:
        | "power"
        | "water"
        | "sanitation"
        | "waste"
        | "rental"
        | "food"
        | "supplies"
        | "entertainment"
        | "other";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  storage: {
    Tables: {
      buckets: {
        Row: {
          allowed_mime_types: string[] | null;
          avif_autodetection: boolean | null;
          created_at: string | null;
          file_size_limit: number | null;
          id: string;
          lifecycle_configuration: Json | null;
          lifecycle_configuration_generation: string | null;
          name: string;
          owner: string | null;
          owner_id: string | null;
          public: boolean | null;
          type: Database["storage"]["Enums"]["buckettype"];
          updated_at: string | null;
          versioning_status: string;
        };
        ComputedFields: never;
        Insert: {
          allowed_mime_types?: string[] | null;
          avif_autodetection?: boolean | null;
          created_at?: string | null;
          file_size_limit?: number | null;
          id: string;
          lifecycle_configuration?: Json | null;
          lifecycle_configuration_generation?: string | null;
          name: string;
          owner?: string | null;
          owner_id?: string | null;
          public?: boolean | null;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string | null;
          versioning_status?: string;
        };
        Update: {
          allowed_mime_types?: string[] | null;
          avif_autodetection?: boolean | null;
          created_at?: string | null;
          file_size_limit?: number | null;
          id?: string;
          lifecycle_configuration?: Json | null;
          lifecycle_configuration_generation?: string | null;
          name?: string;
          owner?: string | null;
          owner_id?: string | null;
          public?: boolean | null;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string | null;
          versioning_status?: string;
        };
        Relationships: [];
      };
      buckets_analytics: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          format: string;
          id: string;
          name: string;
          type: Database["storage"]["Enums"]["buckettype"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          format?: string;
          id?: string;
          name: string;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          format?: string;
          id?: string;
          name?: string;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string;
        };
        Relationships: [];
      };
      buckets_vectors: {
        Row: {
          created_at: string;
          id: string;
          type: Database["storage"]["Enums"]["buckettype"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          type?: Database["storage"]["Enums"]["buckettype"];
          updated_at?: string;
        };
        Relationships: [];
      };
      iceberg_namespaces: {
        Row: {
          bucket_name: string;
          catalog_id: string;
          created_at: string;
          id: string;
          metadata: NonNullable<Json>;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_name: string;
          catalog_id: string;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          name: string;
          updated_at?: string;
        };
        Update: {
          bucket_name?: string;
          catalog_id?: string;
          created_at?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "iceberg_namespaces_catalog_id_fkey";
            columns: ["catalog_id"];
            isOneToOne: false;
            referencedRelation: "buckets_analytics";
            referencedColumns: ["id"];
          },
        ];
      };
      iceberg_tables: {
        Row: {
          bucket_name: string;
          catalog_id: string;
          created_at: string;
          id: string;
          location: string;
          name: string;
          namespace_id: string;
          remote_table_id: string | null;
          shard_id: string | null;
          shard_key: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_name: string;
          catalog_id: string;
          created_at?: string;
          id?: string;
          location: string;
          name: string;
          namespace_id: string;
          remote_table_id?: string | null;
          shard_id?: string | null;
          shard_key?: string | null;
          updated_at?: string;
        };
        Update: {
          bucket_name?: string;
          catalog_id?: string;
          created_at?: string;
          id?: string;
          location?: string;
          name?: string;
          namespace_id?: string;
          remote_table_id?: string | null;
          shard_id?: string | null;
          shard_key?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "iceberg_tables_catalog_id_fkey";
            columns: ["catalog_id"];
            isOneToOne: false;
            referencedRelation: "buckets_analytics";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "iceberg_tables_namespace_id_fkey";
            columns: ["namespace_id"];
            isOneToOne: false;
            referencedRelation: "iceberg_namespaces";
            referencedColumns: ["id"];
          },
        ];
      };
      migrations: {
        Row: {
          executed_at: string | null;
          hash: string;
          id: number;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          executed_at?: string | null;
          hash: string;
          id: number;
          name: string;
        };
        Update: {
          executed_at?: string | null;
          hash?: string;
          id?: number;
          name?: string;
        };
        Relationships: [];
      };
      objects: {
        Row: {
          archived_at: string | null;
          bucket_id: string | null;
          created_at: string | null;
          id: string;
          is_delete_marker: boolean;
          is_versioned: boolean;
          last_accessed_at: string | null;
          metadata: Json | null;
          name: string | null;
          owner: string | null;
          owner_id: string | null;
          path_tokens: string[] | null;
          updated_at: string | null;
          user_metadata: Json | null;
          version: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          bucket_id?: string | null;
          created_at?: string | null;
          id?: string;
          is_delete_marker?: boolean;
          is_versioned?: boolean;
          last_accessed_at?: string | null;
          metadata?: Json | null;
          name?: string | null;
          owner?: string | null;
          owner_id?: string | null;
          path_tokens?: never;
          updated_at?: string | null;
          user_metadata?: Json | null;
          version?: string | null;
        };
        Update: {
          archived_at?: string | null;
          bucket_id?: string | null;
          created_at?: string | null;
          id?: string;
          is_delete_marker?: boolean;
          is_versioned?: boolean;
          last_accessed_at?: string | null;
          metadata?: Json | null;
          name?: string | null;
          owner?: string | null;
          owner_id?: string | null;
          path_tokens?: never;
          updated_at?: string | null;
          user_metadata?: Json | null;
          version?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "objects_bucketId_fkey";
            columns: ["bucket_id"];
            isOneToOne: false;
            referencedRelation: "buckets";
            referencedColumns: ["id"];
          },
        ];
      };
      s3_multipart_uploads: {
        Row: {
          bucket_id: string;
          created_at: string;
          id: string;
          in_progress_size: number;
          key: string;
          metadata: Json | null;
          owner_id: string | null;
          upload_signature: string;
          user_metadata: Json | null;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_id: string;
          created_at?: string;
          id: string;
          in_progress_size?: number;
          key: string;
          metadata?: Json | null;
          owner_id?: string | null;
          upload_signature: string;
          user_metadata?: Json | null;
          version: string;
        };
        Update: {
          bucket_id?: string;
          created_at?: string;
          id?: string;
          in_progress_size?: number;
          key?: string;
          metadata?: Json | null;
          owner_id?: string | null;
          upload_signature?: string;
          user_metadata?: Json | null;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_bucket_id_fkey";
            columns: ["bucket_id"];
            isOneToOne: false;
            referencedRelation: "buckets";
            referencedColumns: ["id"];
          },
        ];
      };
      s3_multipart_uploads_parts: {
        Row: {
          bucket_id: string;
          created_at: string;
          etag: string;
          id: string;
          key: string;
          owner_id: string | null;
          part_number: number;
          size: number;
          upload_id: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_id: string;
          created_at?: string;
          etag: string;
          id?: string;
          key: string;
          owner_id?: string | null;
          part_number: number;
          size?: number;
          upload_id: string;
          version: string;
        };
        Update: {
          bucket_id?: string;
          created_at?: string;
          etag?: string;
          id?: string;
          key?: string;
          owner_id?: string | null;
          part_number?: number;
          size?: number;
          upload_id?: string;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_parts_bucket_id_fkey";
            columns: ["bucket_id"];
            isOneToOne: false;
            referencedRelation: "buckets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "s3_multipart_uploads_parts_upload_id_fkey";
            columns: ["upload_id"];
            isOneToOne: false;
            referencedRelation: "s3_multipart_uploads";
            referencedColumns: ["id"];
          },
        ];
      };
      vector_indexes: {
        Row: {
          bucket_id: string;
          created_at: string;
          data_type: string;
          dimension: number;
          distance_metric: string;
          id: string;
          metadata_configuration: Json | null;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bucket_id: string;
          created_at?: string;
          data_type: string;
          dimension: number;
          distance_metric: string;
          id?: string;
          metadata_configuration?: Json | null;
          name: string;
          updated_at?: string;
        };
        Update: {
          bucket_id?: string;
          created_at?: string;
          data_type?: string;
          dimension?: number;
          distance_metric?: string;
          id?: string;
          metadata_configuration?: Json | null;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vector_indexes_bucket_id_fkey";
            columns: ["bucket_id"];
            isOneToOne: false;
            referencedRelation: "buckets_vectors";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      allow_any_operation: { Args: { expected_operations: string[] }; Returns: boolean };
      allow_only_operation: { Args: { expected_operation: string }; Returns: boolean };
      can_insert_object: {
        Args: { bucketid: string; metadata: Json; name: string; owner: string };
        Returns: undefined;
      };
      extension: { Args: { name: string }; Returns: string };
      filename: { Args: { name: string }; Returns: string };
      foldername: { Args: { name: string }; Returns: string[] };
      get_common_prefix: { Args: { p_delimiter: string; p_key: string; p_prefix: string }; Returns: string };
      get_size_by_bucket: {
        Args: { delete_markers?: string; noncurrent_versions?: string };
        Returns: {
          bucket_id: string;
          size: number;
        }[];
      };
      list_multipart_uploads_with_delimiter: {
        Args: {
          bucket_id: string;
          delimiter_param: string;
          max_keys?: number;
          next_key_token?: string;
          next_upload_token?: string;
          prefix_param: string;
          raw_prefix_param?: string;
        };
        Returns: {
          created_at: string;
          id: string;
          key: string;
        }[];
      };
      list_objects_with_delimiter: {
        Args: {
          _bucket_id: string;
          delete_markers?: string;
          delimiter_param: string;
          max_keys?: number;
          next_token?: string;
          next_token_archived_at?: string;
          next_token_version?: string;
          noncurrent_versions?: string;
          prefix_param: string;
          sort_order?: string;
          start_after?: string;
        };
        Returns: {
          archived_at: string;
          created_at: string;
          id: string;
          is_delete_marker: boolean;
          is_versioned: boolean;
          last_accessed_at: string;
          metadata: Json;
          name: string;
          updated_at: string;
          version: string;
        }[];
      };
      operation: { Args: Record<PropertyKey, never>; Returns: string };
      search: {
        Args: {
          bucketname: string;
          delete_markers?: string;
          levels?: number;
          limits?: number;
          noncurrent_versions?: string;
          offsets?: number;
          prefix: string;
          search?: string;
          sortcolumn?: string;
          sortorder?: string;
        };
        Returns: {
          archived_at: string;
          created_at: string;
          id: string;
          is_delete_marker: boolean;
          is_versioned: boolean;
          last_accessed_at: string;
          metadata: Json;
          name: string;
          updated_at: string;
          version: string;
        }[];
      };
      search_by_timestamp: {
        Args: {
          delete_markers?: string;
          noncurrent_versions?: string;
          p_bucket_id: string;
          p_level: number;
          p_limit: number;
          p_prefix: string;
          p_sort_column: string;
          p_sort_column_after: string;
          p_sort_order: string;
          p_start_after: string;
          p_start_after_version?: string;
        };
        Returns: {
          archived_at: string;
          created_at: string;
          id: string;
          is_delete_marker: boolean;
          is_versioned: boolean;
          key: string;
          last_accessed_at: string;
          metadata: Json;
          name: string;
          updated_at: string;
          version: string;
        }[];
      };
      search_v2: {
        Args: {
          bucket_name: string;
          delete_markers?: string;
          levels?: number;
          limits?: number;
          noncurrent_versions?: string;
          prefix: string;
          sort_column?: string;
          sort_column_after?: string;
          sort_order?: string;
          start_after?: string;
          start_after_archived_at?: string;
          start_after_is_continuation?: boolean;
          start_after_version?: string;
        };
        Returns: {
          archived_at: string;
          created_at: string;
          id: string;
          is_delete_marker: boolean;
          is_versioned: boolean;
          key: string;
          last_accessed_at: string;
          metadata: Json;
          name: string;
          updated_at: string;
          version: string;
        }[];
      };
    };
    Enums: {
      buckettype: "STANDARD" | "ANALYTICS" | "VECTOR";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  pgbouncer: {
    Enums: {},
  },
  pgmq: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["applicant", "member", "admin", "super_admin"],
      bike_ownership: ["camp_owned", "member_stored"],
      budget_category: [
        "infrastructure",
        "kitchen",
        "entertainment",
        "sanitation",
        "power",
        "water",
        "supplies",
        "transportation",
        "contingency",
        "other",
      ],
      dues_type: [
        "base_dues",
        "rv_30amp",
        "rv_50amp",
        "donation",
        "other",
        "standard_dues",
        "supporter_dues",
        "patron_dues",
        "tier_dues",
      ],
      email_failure_class: ["transient", "permanent_invalid", "permanent_complaint", "permanent_suppressed"],
      email_retry_status: [
        "pending",
        "in_progress",
        "delivered",
        "soft_bounced",
        "hard_bounced",
        "complained",
        "suppressed",
        "dead",
      ],
      inventory_category: ["infrastructure", "kitchen", "power", "water", "swag", "tools", "safety", "decor", "other"],
      inventory_condition: ["functional", "needs_repair", "inaccurate", "broken"],
      inventory_usage_category: ["general", "external_gifts", "medical", "restricted", "consumable"],
      payment_status: ["pending", "paid", "overdue", "cancelled"],
      scholarship_status: ["assigned", "used", "expired"],
      task_phase: ["pre_event", "build_week", "burn_week", "strike"],
      task_priority: ["low", "medium", "high", "urgent"],
      task_status: ["open", "completed", "cancelled"],
      task_team: [
        "infrastructure",
        "kitchen",
        "power",
        "water",
        "entertainment",
        "logistics",
        "placement",
        "general",
        "lounge",
      ],
      ticket_status: ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"],
      transport_mode: ["personal_vehicle", "rv", "burner_bus", "rideshare", "other", "burner_air", "private_plane"],
      vehicle_pass_status: ["need_pass", "have_pass", "not_needed"],
      vendor_service_type: [
        "power",
        "water",
        "sanitation",
        "waste",
        "rental",
        "food",
        "supplies",
        "entertainment",
        "other",
      ],
    },
  },
  storage: {
    Enums: {
      buckettype: ["STANDARD", "ANALYTICS", "VECTOR"],
    },
  },
} as const;
