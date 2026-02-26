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
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      application_audit_logs: {
        Row: {
          action: string;
          actor_user_id: string | null;
          application_id: string;
          created_at: string | null;
          details: Json | null;
          id: string;
        };
        Insert: {
          action: string;
          actor_user_id?: string | null;
          application_id: string;
          created_at?: string | null;
          details?: Json | null;
          id?: string;
        };
        Update: {
          action?: string;
          actor_user_id?: string | null;
          application_id?: string;
          created_at?: string | null;
          details?: Json | null;
          id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_audit_logs_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "applications";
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
        ];
      };
      applications: {
        Row: {
          agrees_to_principles: boolean | null;
          assigned_interviewer_id: string | null;
          build_arrival: string | null;
          build_availability: string | null;
          build_available: boolean | null;
          build_skills: string | null;
          burning_man_before: boolean | null;
          burning_man_experience: string | null;
          cal_booking_uid: string | null;
          created_at: string | null;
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
          post_burn_availability: string | null;
          referred_by_user_id: string | null;
          rejection_reason: string | null;
          reviewed_at: string | null;
          reviewed_by_user_id: string | null;
          shelter_mates: string | null;
          shelter_type: string | null;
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
          agrees_to_principles?: boolean | null;
          assigned_interviewer_id?: string | null;
          build_arrival?: string | null;
          build_availability?: string | null;
          build_available?: boolean | null;
          build_skills?: string | null;
          burning_man_before?: boolean | null;
          burning_man_experience?: string | null;
          cal_booking_uid?: string | null;
          created_at?: string | null;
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
          post_burn_availability?: string | null;
          referred_by_user_id?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by_user_id?: string | null;
          shelter_mates?: string | null;
          shelter_type?: string | null;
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
          agrees_to_principles?: boolean | null;
          assigned_interviewer_id?: string | null;
          build_arrival?: string | null;
          build_availability?: string | null;
          build_available?: boolean | null;
          build_skills?: string | null;
          burning_man_before?: boolean | null;
          burning_man_experience?: string | null;
          cal_booking_uid?: string | null;
          created_at?: string | null;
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
          post_burn_availability?: string | null;
          referred_by_user_id?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by_user_id?: string | null;
          shelter_mates?: string | null;
          shelter_type?: string | null;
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
        ];
      };
      bike_inventory: {
        Row: {
          bike_id: string;
          created_at: string | null;
          current_renter_id: string | null;
          id: string;
          notes: string | null;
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
        };
        Insert: {
          created_at?: string | null;
          daily_rate?: number;
          deposit_amount?: number;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
        };
        Update: {
          created_at?: string | null;
          daily_rate?: number;
          deposit_amount?: number;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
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
          slug?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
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
          updated_at?: string | null;
          vendor_id?: string | null;
          year?: number;
        };
        Relationships: [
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
      camp_history: {
        Row: {
          bm_camp_id: string | null;
          camp_name: string;
          created_at: string | null;
          id: string;
          notes: string | null;
          updated_at: string | null;
          user_id: string;
          years: number[];
        };
        Insert: {
          bm_camp_id?: string | null;
          camp_name: string;
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          updated_at?: string | null;
          user_id: string;
          years: number[];
        };
        Update: {
          bm_camp_id?: string | null;
          camp_name?: string;
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          updated_at?: string | null;
          user_id?: string;
          years?: number[];
        };
        Relationships: [
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "camp_history_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      caravan_vehicles: {
        Row: {
          caravan_id: string;
          created_at: string | null;
          id: string;
          position: number | null;
          rideshare_offer_id: string;
        };
        Insert: {
          caravan_id: string;
          created_at?: string | null;
          id?: string;
          position?: number | null;
          rideshare_offer_id: string;
        };
        Update: {
          caravan_id?: string;
          created_at?: string | null;
          id?: string;
          position?: number | null;
          rideshare_offer_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "caravan_vehicles_caravan_id_fkey";
            columns: ["caravan_id"];
            isOneToOne: false;
            referencedRelation: "caravans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "caravan_vehicles_rideshare_offer_id_fkey";
            columns: ["rideshare_offer_id"];
            isOneToOne: false;
            referencedRelation: "rideshare_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "caravan_vehicles_rideshare_offer_id_fkey";
            columns: ["rideshare_offer_id"];
            isOneToOne: false;
            referencedRelation: "will_call_rides";
            referencedColumns: ["offer_id"];
          },
        ];
      };
      caravans: {
        Row: {
          created_at: string | null;
          created_by: string | null;
          departure_date: string;
          departure_time: string | null;
          id: string;
          is_active: boolean | null;
          meeting_point: string | null;
          name: string;
          notes: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          created_by?: string | null;
          departure_date: string;
          departure_time?: string | null;
          id?: string;
          is_active?: boolean | null;
          meeting_point?: string | null;
          name: string;
          notes?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          created_by?: string | null;
          departure_date?: string;
          departure_time?: string | null;
          id?: string;
          is_active?: boolean | null;
          meeting_point?: string | null;
          name?: string;
          notes?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "caravans_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      chat_group_access_logs: {
        Row: {
          accessed_at: string | null;
          chat_group_id: string;
          id: string;
          user_id: string;
        };
        Insert: {
          accessed_at?: string | null;
          chat_group_id: string;
          id?: string;
          user_id: string;
        };
        Update: {
          accessed_at?: string | null;
          chat_group_id?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_group_access_logs_chat_group_id_fkey";
            columns: ["chat_group_id"];
            isOneToOne: false;
            referencedRelation: "chat_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_access_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      chat_group_invitations: {
        Row: {
          chat_group_id: string;
          id: string;
          invited_at: string | null;
          invited_by_user_id: string | null;
          joined_at: string | null;
          notification_sent_email: boolean | null;
          notification_sent_push: boolean | null;
          user_id: string;
        };
        Insert: {
          chat_group_id: string;
          id?: string;
          invited_at?: string | null;
          invited_by_user_id?: string | null;
          joined_at?: string | null;
          notification_sent_email?: boolean | null;
          notification_sent_push?: boolean | null;
          user_id: string;
        };
        Update: {
          chat_group_id?: string;
          id?: string;
          invited_at?: string | null;
          invited_by_user_id?: string | null;
          joined_at?: string | null;
          notification_sent_email?: boolean | null;
          notification_sent_push?: boolean | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_group_invitations_chat_group_id_fkey";
            columns: ["chat_group_id"];
            isOneToOne: false;
            referencedRelation: "chat_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "chat_group_invitations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      chat_groups: {
        Row: {
          created_at: string | null;
          description: string | null;
          display_order: number | null;
          id: string;
          invite_link: string;
          is_active: boolean | null;
          name: string;
          platform: string;
          requires_attending: boolean | null;
          requires_build_crew: boolean | null;
          role_required: string | null;
          status_required: string | null;
          updated_at: string | null;
        };
        Insert: {
          created_at?: string | null;
          description?: string | null;
          display_order?: number | null;
          id?: string;
          invite_link: string;
          is_active?: boolean | null;
          name: string;
          platform: string;
          requires_attending?: boolean | null;
          requires_build_crew?: boolean | null;
          role_required?: string | null;
          status_required?: string | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          display_order?: number | null;
          id?: string;
          invite_link?: string;
          is_active?: boolean | null;
          name?: string;
          platform?: string;
          requires_attending?: boolean | null;
          requires_build_crew?: boolean | null;
          role_required?: string | null;
          status_required?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      device_tokens: {
        Row: {
          created_at: string;
          environment: string;
          id: string;
          is_active: boolean;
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
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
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
          updated_at?: string | null;
          valid_from?: string | null;
          valid_until?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      discounts_applied: {
        Row: {
          applied_at: string | null;
          applied_by: string | null;
          discount_code_id: string;
          id: string;
          user_id: string;
          year: number;
        };
        Insert: {
          applied_at?: string | null;
          applied_by?: string | null;
          discount_code_id: string;
          id?: string;
          user_id: string;
          year: number;
        };
        Update: {
          applied_at?: string | null;
          applied_by?: string | null;
          discount_code_id?: string;
          id?: string;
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
      document_reminders: {
        Row: {
          document_id: string;
          id: string;
          opened_at: string | null;
          reminder_type: string;
          sent_at: string | null;
          user_id: string;
        };
        Insert: {
          document_id: string;
          id?: string;
          opened_at?: string | null;
          reminder_type: string;
          sent_at?: string | null;
          user_id: string;
        };
        Update: {
          document_id?: string;
          id?: string;
          opened_at?: string | null;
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
          document_id: string;
          id: string;
          ip_address: string | null;
          signed_at: string | null;
          user_id: string;
        };
        Insert: {
          document_id: string;
          id?: string;
          ip_address?: string | null;
          signed_at?: string | null;
          user_id: string;
        };
        Update: {
          document_id?: string;
          id?: string;
          ip_address?: string | null;
          signed_at?: string | null;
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
          created_at: string | null;
          deadline: string | null;
          description: string | null;
          document_type: string;
          file_path: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          deadline?: string | null;
          description?: string | null;
          document_type: string;
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          deadline?: string | null;
          description?: string | null;
          document_type?: string;
          file_path?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      dues_payments: {
        Row: {
          category: string | null;
          created_at: string | null;
          description: string;
          discount: number | null;
          dues_type: Database["public"]["Enums"]["dues_type"] | null;
          givebutter_ticket_id: string | null;
          id: string;
          item_type: string | null;
          payment_id: string;
          price: number;
          quantity: number | null;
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
          givebutter_ticket_id?: string | null;
          id?: string;
          item_type?: string | null;
          payment_id: string;
          price: number;
          quantity?: number | null;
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
          givebutter_ticket_id?: string | null;
          id?: string;
          item_type?: string | null;
          payment_id?: string;
          price?: number;
          quantity?: number | null;
          total?: number;
          user_id?: string | null;
          year?: number | null;
        };
        Relationships: [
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
          recipient_count?: number | null;
          sent_at?: string | null;
          sent_by?: string | null;
          subject?: string;
          year?: number;
        };
        Relationships: [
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
      email_filter_presets: {
        Row: {
          created_at: string | null;
          created_by: string | null;
          description: string | null;
          filters: Json;
          id: string;
          is_system: boolean | null;
          name: string;
        };
        Insert: {
          created_at?: string | null;
          created_by?: string | null;
          description?: string | null;
          filters: Json;
          id?: string;
          is_system?: boolean | null;
          name: string;
        };
        Update: {
          created_at?: string | null;
          created_by?: string | null;
          description?: string | null;
          filters?: Json;
          id?: string;
          is_system?: boolean | null;
          name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_filter_presets_created_by_fkey";
            columns: ["created_by"];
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
      fee_assignments: {
        Row: {
          assigned_at: string | null;
          assigned_by: string | null;
          fee_tier_id: string;
          fee_type: string | null;
          id: string;
          notes: string | null;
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
          display_name: string;
          id: string;
          is_active: boolean | null;
          name: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          amount: number;
          created_at?: string | null;
          display_name: string;
          id?: string;
          is_active?: boolean | null;
          name: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          display_name?: string;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      important_dates: {
        Row: {
          category: string | null;
          created_at: string | null;
          date: string;
          description: string | null;
          id: string;
          is_visible: boolean | null;
          notify_days_before: number[] | null;
          title: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          category?: string | null;
          created_at?: string | null;
          date: string;
          description?: string | null;
          id?: string;
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          title: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          category?: string | null;
          created_at?: string | null;
          date?: string;
          description?: string | null;
          id?: string;
          is_visible?: boolean | null;
          notify_days_before?: number[] | null;
          title?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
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
        ];
      };
      interviewer_availability: {
        Row: {
          created_at: string;
          day_of_week: number;
          end_time: string;
          id: string;
          interviewer_id: string;
          start_time: string;
          timezone: string;
        };
        Insert: {
          created_at?: string;
          day_of_week: number;
          end_time: string;
          id?: string;
          interviewer_id: string;
          start_time: string;
          timezone?: string;
        };
        Update: {
          created_at?: string;
          day_of_week?: number;
          end_time?: string;
          id?: string;
          interviewer_id?: string;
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
        ];
      };
      interviewers: {
        Row: {
          created_at: string;
          google_access_token: string | null;
          google_calendar_id: string | null;
          google_refresh_token: string | null;
          google_token_expires_at: string | null;
          id: string;
          is_active: boolean;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          google_access_token?: string | null;
          google_calendar_id?: string | null;
          google_refresh_token?: string | null;
          google_token_expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          google_access_token?: string | null;
          google_calendar_id?: string | null;
          google_refresh_token?: string | null;
          google_token_expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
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
      inventory_items: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"];
          condition_status: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at: string | null;
          description: string | null;
          id: string;
          load_last: boolean | null;
          location: Database["public"]["Enums"]["inventory_location"];
          name: string;
          need_to_purchase: boolean;
          notes: string | null;
          packing_priority: number | null;
          purchase_url: string | null;
          quantity_needed: number | null;
          quantity_on_hand: number;
          unit_cost: number | null;
          updated_at: string | null;
          usage_category: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year: number;
        };
        Insert: {
          category?: Database["public"]["Enums"]["inventory_category"];
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          load_last?: boolean | null;
          location?: Database["public"]["Enums"]["inventory_location"];
          name: string;
          need_to_purchase?: boolean;
          notes?: string | null;
          packing_priority?: number | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number;
          unit_cost?: number | null;
          updated_at?: string | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year?: number;
        };
        Update: {
          category?: Database["public"]["Enums"]["inventory_category"];
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          created_at?: string | null;
          description?: string | null;
          id?: string;
          load_last?: boolean | null;
          location?: Database["public"]["Enums"]["inventory_location"];
          name?: string;
          need_to_purchase?: boolean;
          notes?: string | null;
          packing_priority?: number | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number;
          unit_cost?: number | null;
          updated_at?: string | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
          year?: number;
        };
        Relationships: [];
      };
      inventory_transactions: {
        Row: {
          created_at: string | null;
          id: string;
          item_id: string;
          new_quantity: number;
          notes: string | null;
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
        ];
      };
      members_backup: {
        Row: {
          amount_owed: number | null;
          amount_paid: number | null;
          arrival_date: string | null;
          auth_user_id: string | null;
          birthday: string | null;
          build_arrival_date: string | null;
          cook_or_clean_preference: string | null;
          created_at: string | null;
          departure_date: string | null;
          dietary_restrictions: string[] | null;
          discount_code_id: string | null;
          email: string;
          emergency_contact: string | null;
          fee_tier_id: string | null;
          has_epipen: boolean | null;
          id: string;
          is_attending_this_year: boolean | null;
          is_build_week: boolean | null;
          is_strike: boolean | null;
          name: string;
          payment_status: string | null;
          phone: string | null;
          profile_photo_path: string | null;
          referral_code: string;
          role: string | null;
          status: string | null;
          tshirt_size: string | null;
          updated_at: string | null;
          year_joined: number | null;
          years_attended: number[] | null;
        };
        Insert: {
          amount_owed?: number | null;
          amount_paid?: number | null;
          arrival_date?: string | null;
          auth_user_id?: string | null;
          birthday?: string | null;
          build_arrival_date?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          discount_code_id?: string | null;
          email: string;
          emergency_contact?: string | null;
          fee_tier_id?: string | null;
          has_epipen?: boolean | null;
          id?: string;
          is_attending_this_year?: boolean | null;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          name: string;
          payment_status?: string | null;
          phone?: string | null;
          profile_photo_path?: string | null;
          referral_code: string;
          role?: string | null;
          status?: string | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          year_joined?: number | null;
          years_attended?: number[] | null;
        };
        Update: {
          amount_owed?: number | null;
          amount_paid?: number | null;
          arrival_date?: string | null;
          auth_user_id?: string | null;
          birthday?: string | null;
          build_arrival_date?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          discount_code_id?: string | null;
          email?: string;
          emergency_contact?: string | null;
          fee_tier_id?: string | null;
          has_epipen?: boolean | null;
          id?: string;
          is_attending_this_year?: boolean | null;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          name?: string;
          payment_status?: string | null;
          phone?: string | null;
          profile_photo_path?: string | null;
          referral_code?: string;
          role?: string | null;
          status?: string | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          year_joined?: number | null;
          years_attended?: number[] | null;
        };
        Relationships: [
          {
            foreignKeyName: "members_discount_code_id_fkey";
            columns: ["discount_code_id"];
            isOneToOne: false;
            referencedRelation: "discount_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "members_fee_tier_id_fkey";
            columns: ["fee_tier_id"];
            isOneToOne: false;
            referencedRelation: "fee_tiers";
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
          quantity_per_person: number | null;
          unit: string | null;
        };
        Insert: {
          created_at?: string | null;
          id?: string;
          ingredient: string;
          menu_item_id: string;
          notes?: string | null;
          quantity_per_person?: number | null;
          unit?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          ingredient?: string;
          menu_item_id?: string;
          notes?: string | null;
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
          meal_type: string;
          name: string;
          per_capita_quantity: number | null;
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
          meal_type: string;
          name: string;
          per_capita_quantity?: number | null;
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
          meal_type?: string;
          name?: string;
          per_capita_quantity?: number | null;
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
          sent_at?: string | null;
          status?: string | null;
          title?: string;
          user_ids?: string[];
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount: number;
          created_at: string | null;
          givebutter_transaction_id: string | null;
          id: string;
          payment_date: string | null;
          payment_method: string | null;
          payment_status: string | null;
          raw_webhook_data: Json | null;
          user_id: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          raw_webhook_data?: Json | null;
          user_id?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string | null;
          givebutter_transaction_id?: string | null;
          id?: string;
          payment_date?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          raw_webhook_data?: Json | null;
          user_id?: string | null;
        };
        Relationships: [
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
          otp_code?: string | null;
          otp_expires_at?: string | null;
          phone_number?: string;
          user_id?: string;
          verification_attempts?: number | null;
          verified_at?: string | null;
        };
        Relationships: [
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
      pods: {
        Row: {
          created_at: string | null;
          description: string | null;
          id: string;
          name: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name: string;
          updated_at?: string | null;
          year: number;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          name?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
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
        ];
      };
      profiles: {
        Row: {
          admin_roles: string[] | null;
          arrival_date: string | null;
          bike_type_preference: string | null;
          birthday: string | null;
          build_arrival_date: string | null;
          burner_bus_arrival_date: string | null;
          burner_bus_arrival_time: string | null;
          container_item_count: number | null;
          container_shipping_notes: string | null;
          cook_or_clean_preference: string | null;
          created_at: string | null;
          departure_date: string | null;
          dietary_restrictions: string[] | null;
          email: string;
          emergency_contact: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emergency_contact_relationship: string | null;
          has_epipen: boolean | null;
          has_will_call_ticket: boolean | null;
          id: string;
          is_attending_this_year: boolean | null;
          is_build_week: boolean | null;
          is_strike: boolean | null;
          name: string;
          onesignal_subscription_id: string | null;
          phone: string | null;
          profile_photo_path: string | null;
          referral_code: string;
          role: string | null;
          shift_capabilities: string[] | null;
          status: string | null;
          ticket_confirmation_number: string | null;
          ticket_notes: string | null;
          ticket_status: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode: Database["public"]["Enums"]["transport_mode"] | null;
          tshirt_size: string | null;
          updated_at: string | null;
          wants_bike_rental: boolean | null;
          year_joined: number | null;
          years_attended: number[] | null;
        };
        Insert: {
          admin_roles?: string[] | null;
          arrival_date?: string | null;
          bike_type_preference?: string | null;
          birthday?: string | null;
          build_arrival_date?: string | null;
          burner_bus_arrival_date?: string | null;
          burner_bus_arrival_time?: string | null;
          container_item_count?: number | null;
          container_shipping_notes?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          email: string;
          emergency_contact?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emergency_contact_relationship?: string | null;
          has_epipen?: boolean | null;
          has_will_call_ticket?: boolean | null;
          id: string;
          is_attending_this_year?: boolean | null;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          name: string;
          onesignal_subscription_id?: string | null;
          phone?: string | null;
          profile_photo_path?: string | null;
          referral_code: string;
          role?: string | null;
          shift_capabilities?: string[] | null;
          status?: string | null;
          ticket_confirmation_number?: string | null;
          ticket_notes?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          wants_bike_rental?: boolean | null;
          year_joined?: number | null;
          years_attended?: number[] | null;
        };
        Update: {
          admin_roles?: string[] | null;
          arrival_date?: string | null;
          bike_type_preference?: string | null;
          birthday?: string | null;
          build_arrival_date?: string | null;
          burner_bus_arrival_date?: string | null;
          burner_bus_arrival_time?: string | null;
          container_item_count?: number | null;
          container_shipping_notes?: string | null;
          cook_or_clean_preference?: string | null;
          created_at?: string | null;
          departure_date?: string | null;
          dietary_restrictions?: string[] | null;
          email?: string;
          emergency_contact?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emergency_contact_relationship?: string | null;
          has_epipen?: boolean | null;
          has_will_call_ticket?: boolean | null;
          id?: string;
          is_attending_this_year?: boolean | null;
          is_build_week?: boolean | null;
          is_strike?: boolean | null;
          name?: string;
          onesignal_subscription_id?: string | null;
          phone?: string | null;
          profile_photo_path?: string | null;
          referral_code?: string;
          role?: string | null;
          shift_capabilities?: string[] | null;
          status?: string | null;
          ticket_confirmation_number?: string | null;
          ticket_notes?: string | null;
          ticket_status?: Database["public"]["Enums"]["ticket_status"] | null;
          transport_mode?: Database["public"]["Enums"]["transport_mode"] | null;
          tshirt_size?: string | null;
          updated_at?: string | null;
          wants_bike_rental?: boolean | null;
          year_joined?: number | null;
          years_attended?: number[] | null;
        };
        Relationships: [];
      };
      rideshare_offers: {
        Row: {
          cargo_space: string | null;
          created_at: string | null;
          departure_city: string;
          departure_date: string;
          departure_state: string | null;
          departure_time: string | null;
          destination: string;
          driver_id: string;
          has_vehicle_pass: boolean | null;
          id: string;
          is_active: boolean | null;
          notes: string | null;
          seats_available: number;
          seats_total: number;
          updated_at: string | null;
          vehicle_description: string | null;
          will_call_stop: boolean | null;
          year: number;
        };
        Insert: {
          cargo_space?: string | null;
          created_at?: string | null;
          departure_city: string;
          departure_date: string;
          departure_state?: string | null;
          departure_time?: string | null;
          destination?: string;
          driver_id: string;
          has_vehicle_pass?: boolean | null;
          id?: string;
          is_active?: boolean | null;
          notes?: string | null;
          seats_available: number;
          seats_total: number;
          updated_at?: string | null;
          vehicle_description?: string | null;
          will_call_stop?: boolean | null;
          year?: number;
        };
        Update: {
          cargo_space?: string | null;
          created_at?: string | null;
          departure_city?: string;
          departure_date?: string;
          departure_state?: string | null;
          departure_time?: string | null;
          destination?: string;
          driver_id?: string;
          has_vehicle_pass?: boolean | null;
          id?: string;
          is_active?: boolean | null;
          notes?: string | null;
          seats_available?: number;
          seats_total?: number;
          updated_at?: string | null;
          vehicle_description?: string | null;
          will_call_stop?: boolean | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_offers_driver_id_fkey";
            columns: ["driver_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      rideshare_passengers: {
        Row: {
          confirmed_at: string | null;
          created_at: string | null;
          id: string;
          offer_id: string;
          passenger_id: string;
          status: string | null;
        };
        Insert: {
          confirmed_at?: string | null;
          created_at?: string | null;
          id?: string;
          offer_id: string;
          passenger_id: string;
          status?: string | null;
        };
        Update: {
          confirmed_at?: string | null;
          created_at?: string | null;
          id?: string;
          offer_id?: string;
          passenger_id?: string;
          status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "rideshare_passengers_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "rideshare_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rideshare_passengers_offer_id_fkey";
            columns: ["offer_id"];
            isOneToOne: false;
            referencedRelation: "will_call_rides";
            referencedColumns: ["offer_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_passengers_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      rideshare_requests: {
        Row: {
          cargo_needs: string | null;
          created_at: string | null;
          flexible_dates: boolean | null;
          id: string;
          is_active: boolean | null;
          matched_offer_id: string | null;
          notes: string | null;
          passenger_id: string;
          passengers_count: number | null;
          pickup_city: string;
          pickup_state: string | null;
          preferred_date: string | null;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          cargo_needs?: string | null;
          created_at?: string | null;
          flexible_dates?: boolean | null;
          id?: string;
          is_active?: boolean | null;
          matched_offer_id?: string | null;
          notes?: string | null;
          passenger_id: string;
          passengers_count?: number | null;
          pickup_city: string;
          pickup_state?: string | null;
          preferred_date?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          cargo_needs?: string | null;
          created_at?: string | null;
          flexible_dates?: boolean | null;
          id?: string;
          is_active?: boolean | null;
          matched_offer_id?: string | null;
          notes?: string | null;
          passenger_id?: string;
          passengers_count?: number | null;
          pickup_city?: string;
          pickup_state?: string | null;
          preferred_date?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "rideshare_requests_matched_offer_id_fkey";
            columns: ["matched_offer_id"];
            isOneToOne: false;
            referencedRelation: "rideshare_offers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rideshare_requests_matched_offer_id_fkey";
            columns: ["matched_offer_id"];
            isOneToOne: false;
            referencedRelation: "will_call_rides";
            referencedColumns: ["offer_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "rideshare_requests_passenger_id_fkey";
            columns: ["passenger_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      sap_allocations: {
        Row: {
          created_at: string | null;
          id: string;
          notes: string | null;
          total_allocated: number;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          total_allocated?: number;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          notes?: string | null;
          total_allocated?: number;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      sap_assignments: {
        Row: {
          arrival_date: string | null;
          created_at: string | null;
          id: string;
          license_plate: string | null;
          notes: string | null;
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
          updated_at?: string | null;
          user_id?: string;
          vehicle_description?: string | null;
          year?: number;
        };
        Relationships: [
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
      shelter_assignments: {
        Row: {
          created_at: string | null;
          id: string;
          is_owner: boolean | null;
          shelter_id: string;
          status: string | null;
          updated_at: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string | null;
          id?: string;
          is_owner?: boolean | null;
          shelter_id: string;
          status?: string | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          is_owner?: boolean | null;
          shelter_id?: string;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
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
          owner_user_id: string;
          pod_id: string | null;
          rv_amperage: number | null;
          rv_length_ft: number | null;
          shelter_type: string;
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
          owner_user_id: string;
          pod_id?: string | null;
          rv_amperage?: number | null;
          rv_length_ft?: number | null;
          shelter_type: string;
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
          owner_user_id?: string;
          pod_id?: string | null;
          rv_amperage?: number | null;
          rv_length_ft?: number | null;
          shelter_type?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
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
            foreignKeyName: "shelters_pod_id_fkey";
            columns: ["pod_id"];
            isOneToOne: false;
            referencedRelation: "pods";
            referencedColumns: ["id"];
          },
        ];
      };
      shift_signups: {
        Row: {
          created_at: string | null;
          force_assigned: boolean | null;
          id: string;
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
          role?: string | null;
          shift_id?: string;
          signed_up_by_user_id?: string | null;
          status?: string | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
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
        };
        Insert: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name: string;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          duration_hours?: number | null;
          id?: string;
          name?: string;
        };
        Relationships: [];
      };
      shifts: {
        Row: {
          created_at: string | null;
          end_time: string | null;
          id: string;
          max_slots: number | null;
          notes: string | null;
          self_service_open: boolean | null;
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
          max_slots?: number | null;
          notes?: string | null;
          self_service_open?: boolean | null;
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
          max_slots?: number | null;
          notes?: string | null;
          self_service_open?: boolean | null;
          shift_date?: string;
          shift_type_id?: string;
          start_time?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [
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
      summer_camp_events: {
        Row: {
          airbnb_cost_per_person: number | null;
          created_at: string | null;
          description: string | null;
          end_date: string;
          food_cost_per_person: number | null;
          id: string;
          is_active: boolean | null;
          location: string | null;
          max_attendees: number | null;
          name: string;
          start_date: string;
          year: number;
        };
        Insert: {
          airbnb_cost_per_person?: number | null;
          created_at?: string | null;
          description?: string | null;
          end_date: string;
          food_cost_per_person?: number | null;
          id?: string;
          is_active?: boolean | null;
          location?: string | null;
          max_attendees?: number | null;
          name: string;
          start_date: string;
          year?: number;
        };
        Update: {
          airbnb_cost_per_person?: number | null;
          created_at?: string | null;
          description?: string | null;
          end_date?: string;
          food_cost_per_person?: number | null;
          id?: string;
          is_active?: boolean | null;
          location?: string | null;
          max_attendees?: number | null;
          name?: string;
          start_date?: string;
          year?: number;
        };
        Relationships: [];
      };
      summer_camp_rsvps: {
        Row: {
          amount_paid: number | null;
          created_at: string | null;
          dietary_restrictions: string | null;
          event_id: string;
          id: string;
          lodging_type: string;
          needs_bed: boolean | null;
          notes: string | null;
          owes_airbnb: boolean | null;
          owes_food: boolean | null;
          status: string;
          updated_at: string | null;
          user_id: string;
        };
        Insert: {
          amount_paid?: number | null;
          created_at?: string | null;
          dietary_restrictions?: string | null;
          event_id: string;
          id?: string;
          lodging_type?: string;
          needs_bed?: boolean | null;
          notes?: string | null;
          owes_airbnb?: boolean | null;
          owes_food?: boolean | null;
          status?: string;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          amount_paid?: number | null;
          created_at?: string | null;
          dietary_restrictions?: string | null;
          event_id?: string;
          id?: string;
          lodging_type?: string;
          needs_bed?: boolean | null;
          notes?: string | null;
          owes_airbnb?: boolean | null;
          owes_food?: boolean | null;
          status?: string;
          updated_at?: string | null;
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
      summer_camp_task_signups: {
        Row: {
          completed_at: string | null;
          created_at: string | null;
          id: string;
          status: string;
          task_id: string;
          user_id: string;
        };
        Insert: {
          completed_at?: string | null;
          created_at?: string | null;
          id?: string;
          status?: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string | null;
          id?: string;
          status?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "summer_camp_task_signups_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "summer_camp_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "summer_camp_task_signups_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      summer_camp_tasks: {
        Row: {
          category: string | null;
          created_at: string | null;
          description: string | null;
          estimated_hours: number | null;
          event_id: string;
          id: string;
          is_active: boolean | null;
          max_signups: number | null;
          required_skills: string[] | null;
          title: string;
        };
        Insert: {
          category?: string | null;
          created_at?: string | null;
          description?: string | null;
          estimated_hours?: number | null;
          event_id: string;
          id?: string;
          is_active?: boolean | null;
          max_signups?: number | null;
          required_skills?: string[] | null;
          title: string;
        };
        Update: {
          category?: string | null;
          created_at?: string | null;
          description?: string | null;
          estimated_hours?: number | null;
          event_id?: string;
          id?: string;
          is_active?: boolean | null;
          max_signups?: number | null;
          required_skills?: string[] | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "summer_camp_tasks_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "summer_camp_events";
            referencedColumns: ["id"];
          },
        ];
      };
      task_comments: {
        Row: {
          content: string;
          created_at: string | null;
          id: string;
          task_id: string;
          user_id: string;
        };
        Insert: {
          content: string;
          created_at?: string | null;
          id?: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          content?: string;
          created_at?: string | null;
          id?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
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
          notes: string | null;
          phase: Database["public"]["Enums"]["task_phase"];
          priority: Database["public"]["Enums"]["task_priority"];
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
          notes?: string | null;
          phase?: Database["public"]["Enums"]["task_phase"];
          priority?: Database["public"]["Enums"]["task_priority"];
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
          notes?: string | null;
          phase?: Database["public"]["Enums"]["task_phase"];
          priority?: Database["public"]["Enums"]["task_priority"];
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
      vendor_payments: {
        Row: {
          amount: number;
          created_at: string | null;
          description: string | null;
          due_date: string | null;
          id: string;
          invoice_url: string | null;
          notes: string | null;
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
          paid_date?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string | null;
          vendor_id?: string;
        };
        Relationships: [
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
          service_type: Database["public"]["Enums"]["vendor_service_type"];
          updated_at: string | null;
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
          service_type?: Database["public"]["Enums"]["vendor_service_type"];
          updated_at?: string | null;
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
          service_type?: Database["public"]["Enums"]["vendor_service_type"];
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      waffolympics_ego_entries: {
        Row: {
          content: string;
          created_at: string | null;
          id: string;
          submitted_by: string | null;
          year: number;
        };
        Insert: {
          content: string;
          created_at?: string | null;
          id?: string;
          submitted_by?: string | null;
          year?: number;
        };
        Update: {
          content?: string;
          created_at?: string | null;
          id?: string;
          submitted_by?: string | null;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_ego_entries_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      waffolympics_events: {
        Row: {
          created_at: string | null;
          description: string | null;
          id: string;
          is_active: boolean | null;
          location: string | null;
          max_score: number | null;
          name: string;
          scheduled_time: string | null;
          scoring_type: string | null;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          location?: string | null;
          max_score?: number | null;
          name: string;
          scheduled_time?: string | null;
          scoring_type?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean | null;
          location?: string | null;
          max_score?: number | null;
          name?: string;
          scheduled_time?: string | null;
          scoring_type?: string | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      waffolympics_medals: {
        Row: {
          created_at: string | null;
          id: string;
          medal_type: string;
          notes: string | null;
          quantity_available: number | null;
          quantity_awarded: number | null;
          quantity_ordered: number | null;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          created_at?: string | null;
          id?: string;
          medal_type: string;
          notes?: string | null;
          quantity_available?: number | null;
          quantity_awarded?: number | null;
          quantity_ordered?: number | null;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          medal_type?: string;
          notes?: string | null;
          quantity_available?: number | null;
          quantity_awarded?: number | null;
          quantity_ordered?: number | null;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      waffolympics_roles: {
        Row: {
          created_at: string | null;
          event_id: string | null;
          id: string;
          notes: string | null;
          role_type: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string | null;
          event_id?: string | null;
          id?: string;
          notes?: string | null;
          role_type: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          event_id?: string | null;
          id?: string;
          notes?: string | null;
          role_type?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "waffolympics_roles_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      waffolympics_scores: {
        Row: {
          created_at: string | null;
          event_id: string;
          id: string;
          judge_id: string | null;
          notes: string | null;
          placement: number | null;
          score: number;
          team_id: string;
          updated_at: string | null;
        };
        Insert: {
          created_at?: string | null;
          event_id: string;
          id?: string;
          judge_id?: string | null;
          notes?: string | null;
          placement?: number | null;
          score: number;
          team_id: string;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          event_id?: string;
          id?: string;
          judge_id?: string | null;
          notes?: string | null;
          placement?: number | null;
          score?: number;
          team_id?: string;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "waffolympics_scores_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_judge_id_fkey";
            columns: ["judge_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_standings";
            referencedColumns: ["team_id"];
          },
          {
            foreignKeyName: "waffolympics_scores_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_teams";
            referencedColumns: ["id"];
          },
        ];
      };
      waffolympics_team_members: {
        Row: {
          created_at: string | null;
          id: string;
          role: string | null;
          team_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string | null;
          id?: string;
          role?: string | null;
          team_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string | null;
          id?: string;
          role?: string | null;
          team_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "waffolympics_team_members_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_standings";
            referencedColumns: ["team_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "waffolympics_teams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "interviewer_workload";
            referencedColumns: ["interviewer_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "liability_alerts";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "member_dues_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shelter_occupancy";
            referencedColumns: ["owner_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_eligibility_pool";
            referencedColumns: ["profile_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "shift_gap_members";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "ticket_gaps";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_breakdown";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_payment_status";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "waffolympics_team_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "user_shift_eligibility";
            referencedColumns: ["user_id"];
          },
        ];
      };
      waffolympics_teams: {
        Row: {
          color: string | null;
          created_at: string | null;
          id: string;
          is_active: boolean | null;
          mascot: string | null;
          name: string;
          updated_at: string | null;
          year: number;
        };
        Insert: {
          color?: string | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          mascot?: string | null;
          name: string;
          updated_at?: string | null;
          year?: number;
        };
        Update: {
          color?: string | null;
          created_at?: string | null;
          id?: string;
          is_active?: boolean | null;
          mascot?: string | null;
          name?: string;
          updated_at?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      webhook_logs: {
        Row: {
          created_at: string | null;
          error_message: string | null;
          event_type: string;
          id: string;
          payload: Json;
          processed_at: string | null;
          processing_status: string | null;
          provider: string;
        };
        Insert: {
          created_at?: string | null;
          error_message?: string | null;
          event_type: string;
          id?: string;
          payload: Json;
          processed_at?: string | null;
          processing_status?: string | null;
          provider: string;
        };
        Update: {
          created_at?: string | null;
          error_message?: string | null;
          event_type?: string;
          id?: string;
          payload?: Json;
          processed_at?: string | null;
          processing_status?: string | null;
          provider?: string;
        };
        Relationships: [];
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
          total_actual: number | null;
          total_estimated: number | null;
          variance: number | null;
          year: number | null;
        };
        Relationships: [];
      };
      budget_totals: {
        Row: {
          remaining: number | null;
          total_budget: number | null;
          total_spent: number | null;
          year: number | null;
        };
        Relationships: [];
      };
      build_week_headcount: {
        Row: {
          confirmed_build_week: number | null;
          has_build_arrival: number | null;
          sap_count: number | null;
        };
        Relationships: [];
      };
      container_manifest: {
        Row: {
          condition_status: Database["public"]["Enums"]["inventory_condition"] | null;
          id: string | null;
          load_instruction: string | null;
          load_last: boolean | null;
          location: Database["public"]["Enums"]["inventory_location"] | null;
          name: string | null;
          packing_priority: number | null;
          quantity_on_hand: number | null;
          usage_category: Database["public"]["Enums"]["inventory_usage_category"] | null;
        };
        Insert: {
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          id?: string | null;
          load_instruction?: never;
          load_last?: boolean | null;
          location?: Database["public"]["Enums"]["inventory_location"] | null;
          name?: string | null;
          packing_priority?: number | null;
          quantity_on_hand?: number | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
        };
        Update: {
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          id?: string | null;
          load_instruction?: never;
          load_last?: boolean | null;
          location?: Database["public"]["Enums"]["inventory_location"] | null;
          name?: string | null;
          packing_priority?: number | null;
          quantity_on_hand?: number | null;
          usage_category?: Database["public"]["Enums"]["inventory_usage_category"] | null;
        };
        Relationships: [];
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
          dues_type: Database["public"]["Enums"]["dues_type"] | null;
          member_count: number | null;
          payment_count: number | null;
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
          total_items: number | null;
        };
        Relationships: [];
      };
      inventory_by_location: {
        Row: {
          item_count: number | null;
          location: Database["public"]["Enums"]["inventory_location"] | null;
          total_items: number | null;
          total_value: number | null;
        };
        Relationships: [];
      };
      inventory_shopping_list: {
        Row: {
          category: Database["public"]["Enums"]["inventory_category"] | null;
          condition_status: Database["public"]["Enums"]["inventory_condition"] | null;
          estimated_cost: number | null;
          id: string | null;
          name: string | null;
          notes: string | null;
          purchase_url: string | null;
          quantity_needed: number | null;
          quantity_on_hand: number | null;
          quantity_to_buy: number | null;
          unit_cost: number | null;
        };
        Insert: {
          category?: Database["public"]["Enums"]["inventory_category"] | null;
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          estimated_cost?: never;
          id?: string | null;
          name?: string | null;
          notes?: string | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number | null;
          quantity_to_buy?: never;
          unit_cost?: number | null;
        };
        Update: {
          category?: Database["public"]["Enums"]["inventory_category"] | null;
          condition_status?: Database["public"]["Enums"]["inventory_condition"] | null;
          estimated_cost?: never;
          id?: string | null;
          name?: string | null;
          notes?: string | null;
          purchase_url?: string | null;
          quantity_needed?: number | null;
          quantity_on_hand?: number | null;
          quantity_to_buy?: never;
          unit_cost?: number | null;
        };
        Relationships: [];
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
        Insert: {
          arrival_date?: string | null;
          days_until_arrival?: never;
          email?: string | null;
          name?: string | null;
          phone?: string | null;
          unsigned_documents?: never;
          urgency?: never;
          user_id?: string | null;
        };
        Update: {
          arrival_date?: string | null;
          days_until_arrival?: never;
          email?: string | null;
          name?: string | null;
          phone?: string | null;
          unsigned_documents?: never;
          urgency?: never;
          user_id?: string | null;
        };
        Relationships: [];
      };
      member_dues_status: {
        Row: {
          email: string | null;
          has_paid_base_dues: boolean | null;
          has_paid_rv_dues: boolean | null;
          member_status: string | null;
          name: string | null;
          rv_type: string | null;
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
          rv_type?: never;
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
          rv_type?: never;
          total_paid?: never;
          user_id?: string | null;
          year?: never;
        };
        Relationships: [];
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
        Insert: {
          arrival_date?: string | null;
          days_attending?: never;
          departure_date?: string | null;
          email?: string | null;
          name?: string | null;
          phone?: string | null;
          shift_count?: never;
          user_id?: string | null;
        };
        Update: {
          arrival_date?: string | null;
          days_attending?: never;
          departure_date?: string | null;
          email?: string | null;
          name?: string | null;
          phone?: string | null;
          shift_count?: never;
          user_id?: string | null;
        };
        Relationships: [];
      };
      strike_crew_headcount: {
        Row: {
          strike_crew_count: number | null;
        };
        Relationships: [];
      };
      tasks_by_phase: {
        Row: {
          completed_count: number | null;
          completed_hours: number | null;
          phase: Database["public"]["Enums"]["task_phase"] | null;
          status: Database["public"]["Enums"]["task_status"] | null;
          task_count: number | null;
          total_hours: number | null;
        };
        Relationships: [];
      };
      tasks_by_team: {
        Row: {
          blocked: number | null;
          completed: number | null;
          in_progress: number | null;
          not_started: number | null;
          team: Database["public"]["Enums"]["task_team"] | null;
          total_hours: number | null;
          total_tasks: number | null;
        };
        Relationships: [];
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
          payment_status?: never;
          user_id?: string | null;
          year?: never;
        };
        Relationships: [];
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
          year: number | null;
        };
        Relationships: [];
      };
      waffolympics_standings: {
        Row: {
          bronze_medals: number | null;
          color: string | null;
          events_competed: number | null;
          gold_medals: number | null;
          silver_medals: number | null;
          team_id: string | null;
          team_name: string | null;
          total_points: number | null;
          year: number | null;
        };
        Relationships: [];
      };
      will_call_rides: {
        Row: {
          departure_city: string | null;
          departure_date: string | null;
          departure_time: string | null;
          driver_name: string | null;
          offer_id: string | null;
          seats_available: number | null;
          will_call_stop: boolean | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      calculate_sap_needs: {
        Args: never;
        Returns: {
          arrival_date: string;
          exemption_reason: string;
          name: string;
          needs_sap: boolean;
          transport_mode: Database["public"]["Enums"]["transport_mode"];
          user_id: string;
        }[];
      };
      calculate_trash_quota: { Args: { user_id: string }; Returns: number };
      categorize_line_item: { Args: { description: string }; Returns: string };
      check_task_dependencies: {
        Args: { task_id: string };
        Returns: {
          dependency_id: string;
          dependency_status: Database["public"]["Enums"]["task_status"];
          dependency_title: string;
          is_blocking: boolean;
        }[];
      };
      current_user_has_role: { Args: { role_name: string }; Returns: boolean };
      custom_access_token_hook: { Args: { event: Json }; Returns: Json };
      generate_referral_code: { Args: never; Returns: string };
      get_amount_owed: {
        Args: { p_user_id: string; p_year: number };
        Returns: number;
      };
      get_amount_paid: {
        Args: { p_user_id: string; p_year: number };
        Returns: number;
      };
      get_next_interviewer: { Args: never; Returns: string };
      get_payment_status: {
        Args: { p_user_id: string; p_year: number };
        Returns: string;
      };
      get_user_payment_details: {
        Args: { p_user_id: string; p_year?: number };
        Returns: {
          amount_owed: number;
          amount_paid: number;
          balance: number;
          fee_tier_amount: number;
          fee_tier_name: string;
          out_user_id: string;
          out_year: number;
          payment_status: string;
          total_discounts: number;
        }[];
      };
      get_user_role: { Args: never; Returns: string };
      has_admin_role: {
        Args: { role_name: string; user_id: string };
        Returns: boolean;
      };
      has_role: { Args: { required_role: string }; Returns: boolean };
      increment_discount_code_usage: {
        Args: { code_id: string };
        Returns: undefined;
      };
      is_admin: { Args: never; Returns: boolean };
      is_super_admin: { Args: never; Returns: boolean };
      send_push_notification: {
        Args: {
          p_body: string;
          p_category: string;
          p_data?: Json;
          p_title: string;
          p_user_ids: string[];
        };
        Returns: Json;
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
        | "standard_dues"
        | "supporter_dues"
        | "patron_dues"
        | "rv_30amp"
        | "rv_50amp"
        | "donation"
        | "other";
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
      inventory_location:
        | "container_b1"
        | "container_b2"
        | "container_b3"
        | "chilly"
        | "storage_unit"
        | "personal"
        | "onsite"
        | "offsite"
        | "unknown";
      inventory_usage_category: "general" | "external_gifts" | "medical" | "restricted" | "consumable";
      payment_status: "pending" | "paid" | "overdue" | "cancelled";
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
        | "general";
      ticket_status: "have_ticket" | "need_ticket" | "step_enrolled" | "low_income_approved";
      transport_mode: "personal_vehicle" | "rv" | "burner_bus" | "rideshare" | "other";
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
  graphql_public: {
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
        "standard_dues",
        "supporter_dues",
        "patron_dues",
        "rv_30amp",
        "rv_50amp",
        "donation",
        "other",
      ],
      inventory_category: ["infrastructure", "kitchen", "power", "water", "swag", "tools", "safety", "decor", "other"],
      inventory_condition: ["functional", "needs_repair", "inaccurate", "broken"],
      inventory_location: [
        "container_b1",
        "container_b2",
        "container_b3",
        "chilly",
        "storage_unit",
        "personal",
        "onsite",
        "offsite",
        "unknown",
      ],
      inventory_usage_category: ["general", "external_gifts", "medical", "restricted", "consumable"],
      payment_status: ["pending", "paid", "overdue", "cancelled"],
      task_phase: ["pre_event", "build_week", "burn_week", "strike"],
      task_priority: ["low", "medium", "high", "urgent"],
      task_status: ["not_started", "in_progress", "completed", "blocked", "cancelled"],
      task_team: ["infrastructure", "kitchen", "power", "water", "entertainment", "logistics", "placement", "general"],
      ticket_status: ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"],
      transport_mode: ["personal_vehicle", "rv", "burner_bus", "rideshare", "other"],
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
