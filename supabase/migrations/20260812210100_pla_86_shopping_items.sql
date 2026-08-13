-- PLA-86: shopping list for procurement tracking, integrated with inventory.

set lock_timeout = '2s';
set statement_timeout = '30s';

CREATE TABLE "public"."shopping_items" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "title" text NOT NULL,
    "quantity" integer,
    "unit_cost" numeric(10,2),
    "store" text,
    "notes" text,
    "status" text DEFAULT 'open' NOT NULL,
    "assignee_id" uuid,
    "team" "public"."task_team",
    "due_date" date,
    "inventory_item_id" uuid,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "org_id" uuid NOT NULL,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "shopping_items_status_check" CHECK (("status" = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text]))),
    CONSTRAINT "shopping_items_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "public"."shopping_items" OWNER TO "postgres";

ALTER TABLE ONLY "public"."shopping_items"
    ADD CONSTRAINT "shopping_items_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "public"."profiles"("id");

ALTER TABLE ONLY "public"."shopping_items"
    ADD CONSTRAINT "shopping_items_inventory_item_id_fkey" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id");

ALTER TABLE ONLY "public"."shopping_items"
    ADD CONSTRAINT "shopping_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");

CREATE INDEX "idx_shopping_items_year_status" ON "public"."shopping_items" USING "btree" ("year", "status");
CREATE INDEX "idx_shopping_items_inventory_item" ON "public"."shopping_items" USING "btree" ("inventory_item_id") WHERE ("inventory_item_id" IS NOT NULL);
CREATE INDEX "idx_shopping_items_org_year" ON "public"."shopping_items" USING "btree" ("org_id", "year");

ALTER TABLE "public"."shopping_items" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "shopping_items_write_admin" ON "public"."shopping_items" AS PERMISSIVE FOR ALL TO "authenticated"
  USING (((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = shopping_items.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))))
  WITH CHECK (((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = shopping_items.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))));

GRANT ALL ON TABLE "public"."shopping_items" TO "anon";
GRANT ALL ON TABLE "public"."shopping_items" TO "authenticated";
GRANT ALL ON TABLE "public"."shopping_items" TO "service_role";
