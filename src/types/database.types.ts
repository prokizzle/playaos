export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4";
  };
  public: {
    Tables: {
      account_merge_logs: {
        Row: {
          details: Json | null;
          id: string;
          merged_at: string;
          merged_auth_provider: string | null;
          merged_by: string;
          merged_profile_email: string;
          primary_profile_id: string;
        };
        Insert: {
          details?: Json | null;
          id?: string;
          merged_at?: string;
          merged_auth_provider?: string | null;
          merged_by: string;
          merged_profile_email: string;
          primary_profile_id: string;
        };
        Update: {
          details?: Json | null;
          id?: string;
          merged_at?: string;
          merged_auth_provider?: string | null;
          merged_by?: string;
          merged_profile_email?: string;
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
      admin_google_tokens: {
        Row: {
          access_token: string;
          created_at: string;
          granted_scopes: string[];
          id: string;
          org_id: string;
          refresh_token: string;
          token_expires_at: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          access_token: string;
          created_at?: string;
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
          ticket_status: string | null;
          updated_at: string | null;
          user_id: string;
          why_join: string | null;
          year: number;
        };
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
          ticket_status?: string | null;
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
          ticket_status?: string | null;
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
      camp_settings: {
        Row: {
          description: string | null;
          key: string;
          org_id: string;
          updated_at: string | null;
          updated_by: string | null;
          value: string;
        };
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
            columns: ["rolled_from_year"];
            isOneToOne: false;
            referencedRelation: "camp_years";
            referencedColumns: ["year"];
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
          id: string;
          is_active: boolean | null;
          max_uses: number | null;
          org_id: string;
          updated_at: string | null;
          valid_from: string | null;
          valid_until: string | null;
          year: number;
        };
        Insert: {
          applies_to?: string[] | null;
          code: string;
          created_at?: string | null;
          current_uses?: number | null;
          description?: string | null;
          discount_type: string;
          discount_value: number;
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
          dismissed_by: string;
          id: string;
          profile_id_a: string;
          profile_id_b: string;
        };
        Insert: {
          dismissed_at?: string;
          dismissed_by: string;
          id?: string;
          profile_id_a: string;
          profile_id_b: string;
        };
        Update: {
          dismissed_at?: string;
          dismissed_by?: string;
          id?: string;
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
          documenso_document_id: string | null;
          document_id: string;
          id: string;
          ip_address: string | null;
          org_id: string;
          signature_image_path: string | null;
          signature_type: string;
          signed_at: string | null;
          signed_pdf_path: string | null;
          signer_name: string | null;
          user_id: string;
        };
        Insert: {
          documenso_document_id?: string | null;
          document_id: string;
          id?: string;
          ip_address?: string | null;
          org_id: string;
          signature_image_path?: string | null;
          signature_type?: string;
          signed_at?: string | null;
          signed_pdf_path?: string | null;
          signer_name?: string | null;
          user_id: string;
        };
        Update: {
          documenso_document_id?: string | null;
          document_id?: string;
          id?: string;
          ip_address?: string | null;
          org_id?: string;
          signature_image_path?: string | null;
          signature_type?: string;
          signed_at?: string | null;
          signed_pdf_path?: string | null;
          signer_name?: string | null;
          user_id?: string;
        };
        Relationships: [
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
          file_path: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          org_id: string;
          requires_esignature: boolean | null;
          source: string;
          updated_at: string | null;
          version: number;
          year: number;
        };
        Insert: {
          content?: Json | null;
          created_at?: string | null;
          deadline?: string | null;
          description?: string | null;
          documenso_template_id?: string | null;
          document_type: string;
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          org_id: string;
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
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          org_id?: string;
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
            foreignKeyName: "payment_line_items_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_current_year";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "payment_line_items_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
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
          sent_at: string | null;
          user_id: string;
        };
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
          recipient_count: number | null;
          sent_at: string | null;
          sent_by: string | null;
          subject: string;
          year: number;
        };
        Insert: {
          body: string;
          body_html?: string | null;
          created_at?: string | null;
          filter_criteria?: Json | null;
          filters?: Json | null;
          id?: string;
          org_id: string;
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
          broadcast_id: string | null;
          clicked_at: string | null;
          email_type: string;
          id: string;
          opened_at: string | null;
          org_id: string;
          sent_at: string | null;
          subject: string;
          user_id: string | null;
        };
        Insert: {
          broadcast_id?: string | null;
          clicked_at?: string | null;
          email_type: string;
          id?: string;
          opened_at?: string | null;
          org_id: string;
          sent_at?: string | null;
          subject: string;
          user_id?: string | null;
        };
        Update: {
          broadcast_id?: string | null;
          clicked_at?: string | null;
          email_type?: string;
          id?: string;
          opened_at?: string | null;
          org_id?: string;
          sent_at?: string | null;
          subject?: string;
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
      email_templates: {
        Row: {
          body_rich: Json;
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          org_id: string;
          subject: string;
          template_key: string;
          updated_at: string | null;
          updated_by: string | null;
        };
        Insert: {
          body_rich: Json;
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
          body_rich?: Json;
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
          guideline: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          org_id: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          amount: number;
          created_at?: string | null;
          description?: string | null;
          display_name: string;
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
      important_dates: {
        Row: {
          category: string | null;
          created_at: string | null;
          date: string;
          description: string | null;
          end_date: string | null;
          id: string;
          is_visible: boolean | null;
          notify_days_before: number[] | null;
          org_id: string;
          title: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          category?: string | null;
          created_at?: string | null;
          date: string;
          description?: string | null;
          end_date?: string | null;
          id?: string;
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          org_id: string;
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
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          org_id?: string;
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
          unit_cost: number | null;
          updated_at: string | null;
          usage_category: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year: number | null;
        };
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
          wants_bike_rental: boolean | null;
          year: number;
        };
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
          priority: string | null;
          status: string;
          updated_at: string | null;
          user_id: string;
          year: number;
        };
        Insert: {
          category_id: string;
          created_at?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          org_id: string;
          priority?: string | null;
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
          priority?: string | null;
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
      member_tag_assignments: {
        Row: {
          assigned_at: string | null;
          assigned_by: string | null;
          id: string;
          org_id: string;
          tag_id: string;
          user_id: string;
        };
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
            foreignKeyName: "member_tag_assignments_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "member_tags";
            referencedColumns: ["id"];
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
      org_integrations: {
        Row: {
          created_at: string;
          credentials: Json;
          id: string;
          is_active: boolean;
          metadata: Json;
          org_id: string | null;
          provider: string;
          scope: string;
          updated_at: string;
          verified_at: string | null;
        };
        Insert: {
          created_at?: string;
          credentials?: Json;
          id?: string;
          is_active?: boolean;
          metadata?: Json;
          org_id?: string | null;
          provider: string;
          scope?: string;
          updated_at?: string;
          verified_at?: string | null;
        };
        Update: {
          created_at?: string;
          credentials?: Json;
          id?: string;
          is_active?: boolean;
          metadata?: Json;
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
          clerk_org_id: string;
          created_at: string | null;
          crowded_chapter_id: string | null;
          crowded_org_id: string | null;
          crowded_status: string | null;
          custom_domain: string | null;
          description: string | null;
          features: Json | null;
          financial_provider: string | null;
          hero_url: string | null;
          id: string;
          logo_url: string | null;
          name: string;
          onboarding_dismissed: boolean | null;
          owner_clerk_user_id: string | null;
          plan: string | null;
          plan_expires_at: string | null;
          preset: string | null;
          settings: Json | null;
          slug: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          tagline: string | null;
          updated_at: string | null;
        };
        Insert: {
          clerk_org_id: string;
          created_at?: string | null;
          crowded_chapter_id?: string | null;
          crowded_org_id?: string | null;
          crowded_status?: string | null;
          custom_domain?: string | null;
          description?: string | null;
          features?: Json | null;
          financial_provider?: string | null;
          hero_url?: string | null;
          id?: string;
          logo_url?: string | null;
          name: string;
          onboarding_dismissed?: boolean | null;
          owner_clerk_user_id?: string | null;
          plan?: string | null;
          plan_expires_at?: string | null;
          preset?: string | null;
          settings?: Json | null;
          slug: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          tagline?: string | null;
          updated_at?: string | null;
        };
        Update: {
          clerk_org_id?: string;
          created_at?: string | null;
          crowded_chapter_id?: string | null;
          crowded_org_id?: string | null;
          crowded_status?: string | null;
          custom_domain?: string | null;
          description?: string | null;
          features?: Json | null;
          financial_provider?: string | null;
          hero_url?: string | null;
          id?: string;
          logo_url?: string | null;
          name?: string;
          onboarding_dismissed?: boolean | null;
          owner_clerk_user_id?: string | null;
          plan?: string | null;
          plan_expires_at?: string | null;
          preset?: string | null;
          settings?: Json | null;
          slug?: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          tagline?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      packing_list_categories: {
        Row: {
          created_at: string | null;
          id: string;
          name: string;
          org_id: string;
          sort_order: number | null;
        };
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
          priority: string | null;
          sort_order: number | null;
        };
        Insert: {
          category_id: string;
          created_at?: string | null;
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
          id?: string;
          name?: string;
          notes?: string | null;
          org_id?: string;
          priority?: string | null;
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
      payments: {
        Row: {
          amount: number;
          created_at: string | null;
          givebutter_transaction_id: string | null;
          id: string;
          org_id: string;
          payment_date: string | null;
          payment_method: string | null;
          payment_status: string | null;
          raw_webhook_data: Json | null;
          refunded_at: string | null;
          user_id: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          org_id: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          raw_webhook_data?: Json | null;
          refunded_at?: string | null;
          user_id?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          org_id?: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          raw_webhook_data?: Json | null;
          refunded_at?: string | null;
          user_id?: string | null;
        };
        Relationships: [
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
      profile_edit_logs: {
        Row: {
          changes: Json;
          created_at: string;
          editor_user_id: string;
          id: string;
          org_id: string;
          profile_id: string;
        };
        Insert: {
          changes?: Json;
          created_at?: string;
          editor_user_id: string;
          id?: string;
          org_id: string;
          profile_id: string;
        };
        Update: {
          changes?: Json;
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
          admin_title: string | null;
          bike_rental_interest: boolean | null;
          bio: string | null;
          birthday: string | null;
          burning_man_before: boolean | null;
          clerk_user_id: string | null;
          created_at: string | null;
          custom_fields: Json | null;
          dietary_restrictions: string[] | null;
          directory_name_display: string;
          email: string;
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
          onboarding_password_done: boolean;
          onesignal_subscription_id: string | null;
          org_id: string;
          other_allergies: string | null;
          phone: string | null;
          playa_name: string | null;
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
          team_interests: string[] | null;
          tshirt_size: string | null;
          updated_at: string | null;
          whatsapp_joined_at: string | null;
          whatsapp_opt_in: boolean | null;
          year_joined: number | null;
        };
        Insert: {
          admin_notification_prefs?: Json | null;
          admin_roles?: string[] | null;
          admin_title?: string | null;
          bike_rental_interest?: boolean | null;
          bio?: string | null;
          birthday?: string | null;
          burning_man_before?: boolean | null;
          clerk_user_id?: string | null;
          created_at?: string | null;
          custom_fields?: Json | null;
          dietary_restrictions?: string[] | null;
          directory_name_display?: string;
          email: string;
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
          name?: string | null;
          onboarding_password_done?: boolean;
          onesignal_subscription_id?: string | null;
          org_id: string;
          other_allergies?: string | null;
          phone?: string | null;
          playa_name?: string | null;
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
          admin_title?: string | null;
          bike_rental_interest?: boolean | null;
          bio?: string | null;
          birthday?: string | null;
          burning_man_before?: boolean | null;
          clerk_user_id?: string | null;
          created_at?: string | null;
          custom_fields?: Json | null;
          dietary_restrictions?: string[] | null;
          directory_name_display?: string;
          email?: string;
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
          name?: string | null;
          onboarding_password_done?: boolean;
          onesignal_subscription_id?: string | null;
          org_id?: string;
          other_allergies?: string | null;
          phone?: string | null;
          playa_name?: string | null;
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
          owner_user_id: string;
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
          owner_user_id: string;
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
          owner_user_id?: string;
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
        };
        Insert: {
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
        };
        Update: {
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
        };
        Insert: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name: string;
          org_id: string;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shift_types_org_id_organizations_id_fk";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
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
          shift_date: string;
          shift_type_id: string;
          start_time: string | null;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          end_time?: string | null;
          id?: string;
          is_published?: boolean | null;
          max_slots?: number | null;
          notes?: string | null;
          org_id: string;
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
      task_comments: {
        Row: {
          content: string;
          created_at: string | null;
          id: string;
          org_id: string;
          task_id: string;
          user_id: string;
        };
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
          sort_order: number | null;
          status: Database["public"]["Enums"]["task_status"];
          team: Database["public"]["Enums"]["task_team"];
          title: string;
          updated_at: string | null;
          year: number;
        };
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
          sort_order?: number | null;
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
          sort_order?: number | null;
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
          content: Json;
          created_at: string;
          description: string | null;
          id: string;
          is_system: boolean;
          name: string;
          org_id: string | null;
          slug: string;
          updated_at: string;
        };
        Insert: {
          category: string;
          content: Json;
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
          content?: Json;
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
          payload: Json;
          processed_at: string | null;
          processing_status: string | null;
          provider: string;
          provider_event_id: string | null;
        };
        Insert: {
          created_at?: string | null;
          error_message?: string | null;
          event_type: string;
          id?: string;
          org_id: string;
          payload: Json;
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
          payload?: Json;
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
          type_id: string | null;
          type_name: string | null;
        };
        Relationships: [];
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
          sap_count: number | null;
        };
        Relationships: [];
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
          total_present: number | null;
          vegans: number | null;
          vegetarians: number | null;
        };
        Relationships: [];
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
        Relationships: [];
      };
      interviewer_workload: {
        Row: {
          completed_interviews: number | null;
          interviewer_id: string | null;
          interviewer_name: string | null;
          last_assigned_at: string | null;
          pending_interviews: number | null;
          total_assigned: number | null;
        };
        Relationships: [];
      };
      inventory_by_category: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"] | null;
          item_count: number | null;
          items_to_purchase: number | null;
          org_id: string | null;
          total_items: number | null;
        };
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
          total_with_restrictions: number | null;
          year: number | null;
        };
        Relationships: [];
      };
      kitchen_ingredient_needs: {
        Row: {
          date: string | null;
          description: string | null;
          headcount: number | null;
          meal_type: string | null;
          menu_item: string | null;
          per_capita_quantity: number | null;
          quantity_needed: number | null;
        };
        Relationships: [];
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
        Relationships: [];
      };
      member_current_year: {
        Row: {
          admin_notification_prefs: Json | null;
          admin_roles: string[] | null;
          admin_title: string | null;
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
          onesignal_subscription_id: string | null;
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
          email: string | null;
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
        Insert: {
          email?: string | null;
          has_paid_base_dues?: never;
          has_paid_rv_dues?: never;
          member_status?: string | null;
          name?: string | null;
          org_id?: string | null;
          owns_rv_shelter?: never;
          rv_amperage?: never;
          rv_type?: never;
          total_donations?: never;
          total_paid?: never;
          user_id?: string | null;
          year?: never;
        };
        Update: {
          email?: string | null;
          has_paid_base_dues?: never;
          has_paid_rv_dues?: never;
          member_status?: string | null;
          name?: string | null;
          org_id?: string | null;
          owns_rv_shelter?: never;
          rv_amperage?: never;
          rv_type?: never;
          total_donations?: never;
          total_paid?: never;
          user_id?: string | null;
          year?: never;
        };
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
        Relationships: [];
      };
      pg_stat_statements_info: {
        Row: {
          dealloc: number | null;
          stats_reset: string | null;
        };
        Relationships: [];
      };
      rv_amperage_totals: {
        Row: {
          amperage: string | null;
          rv_count: number | null;
          total_length_ft: number | null;
        };
        Relationships: [];
      };
      sap_summary: {
        Row: {
          assigned_count: number | null;
          assignments: Json[] | null;
          remaining: number | null;
          total_allocated: number | null;
          year: number | null;
        };
        Relationships: [];
      };
      shelter_occupancy: {
        Row: {
          max_occupants: number | null;
          members: string[] | null;
          occupant_count: number | null;
          owner_id: string | null;
          owner_name: string | null;
          rv_amperage: number | null;
          shelter_id: string | null;
          shelter_name: string | null;
          shelter_type: string | null;
        };
        Relationships: [];
      };
      shelter_type_distribution: {
        Row: {
          current_occupants: number | null;
          shelter_count: number | null;
          shelter_type: string | null;
          total_capacity: number | null;
        };
        Relationships: [];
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
        Relationships: [];
      };
      strike_crew_headcount: {
        Row: {
          strike_crew_count: number | null;
        };
        Relationships: [];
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
          blocked: number | null;
          completed: number | null;
          in_progress: number | null;
          not_started: number | null;
          org_id: string | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          total_hours: number | null;
          total_tasks: number | null;
        };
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
        Relationships: [];
      };
      tshirt_size_totals: {
        Row: {
          count: number | null;
          size: string | null;
        };
        Relationships: [];
      };
      user_payment_breakdown: {
        Row: {
          addon_dues_owed: number | null;
          base_dues_owed: number | null;
          base_dues_paid: number | null;
          donations_paid: number | null;
          email: string | null;
          name: string | null;
          rv_dues_paid: number | null;
          user_id: string | null;
          year: number | null;
        };
        Insert: {
          addon_dues_owed?: never;
          base_dues_owed?: never;
          base_dues_paid?: never;
          donations_paid?: never;
          email?: string | null;
          name?: string | null;
          rv_dues_paid?: never;
          user_id?: string | null;
          year?: never;
        };
        Update: {
          addon_dues_owed?: never;
          base_dues_owed?: never;
          base_dues_paid?: never;
          donations_paid?: never;
          email?: string | null;
          name?: string | null;
          rv_dues_paid?: never;
          user_id?: string | null;
          year?: never;
        };
        Relationships: [];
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
        Insert: {
          amount_owed?: never;
          amount_paid?: never;
          balance?: never;
          email?: string | null;
          name?: string | null;
          org_id?: string | null;
          payment_status?: never;
          user_id?: string | null;
          year?: never;
        };
        Update: {
          amount_owed?: never;
          amount_paid?: never;
          balance?: never;
          email?: string | null;
          name?: string | null;
          org_id?: string | null;
          payment_status?: never;
          user_id?: string | null;
          year?: never;
        };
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
        Relationships: [];
      };
    };
    Functions: {
      cron_application_audit: { Args: never; Returns: undefined };
      cron_draft_cleanup: { Args: never; Returns: undefined };
      cron_rate_limits_cleanup: { Args: never; Returns: undefined };
      cron_stale_bookings: { Args: never; Returns: undefined };
      cron_webhook_alerts: { Args: never; Returns: undefined };
      get_auth_metadata: {
        Args: { user_ids: string[] };
        Returns: {
          last_sign_in_at: string;
          provider: string;
          user_id: string;
        }[];
      };
      pgmq_delete: {
        Args: { msg_id: number; queue_name: string };
        Returns: boolean;
      };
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
        Args: never;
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
      pgmq_read: {
        Args: { qty: number; queue_name: string; vt: number };
        Returns: unknown[];
        SetofOptions: {
          from: "*";
          to: "message_record";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      pgmq_send: {
        Args: { message: Json; queue_name: string };
        Returns: number[];
      };
      process_analytics_queue: { Args: never; Returns: undefined };
      seed_default_inventory_locations: {
        Args: { p_org_id: string };
        Returns: undefined;
      };
      transfer_auth_identities: {
        Args: { source_user_id: string; target_user_id: string };
        Returns: undefined;
      };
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
      task_status: "not_started" | "in_progress" | "completed" | "blocked" | "cancelled";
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
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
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
      inventory_category: ["infrastructure", "kitchen", "power", "water", "swag", "tools", "safety", "decor", "other"],
      inventory_condition: ["functional", "needs_repair", "inaccurate", "broken"],
      inventory_usage_category: ["general", "external_gifts", "medical", "restricted", "consumable"],
      payment_status: ["pending", "paid", "overdue", "cancelled"],
      scholarship_status: ["assigned", "used", "expired"],
      task_phase: ["pre_event", "build_week", "burn_week", "strike"],
      task_priority: ["low", "medium", "high", "urgent"],
      task_status: ["not_started", "in_progress", "completed", "blocked", "cancelled"],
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
} as const;
