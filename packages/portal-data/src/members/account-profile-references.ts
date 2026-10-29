import type { Tx } from "@playa-os/db";
import { sql } from "drizzle-orm";

/** Include future child tables so a cascade never silently discards camp history. */
export async function getProfileReferences(tx: Tx) {
  return tx.execute<{ table_name: string; column_name: string; has_org: boolean }>(sql`
    select c.relname as table_name, a.attname as column_name,
      exists(select 1 from pg_attribute oa where oa.attrelid = c.oid and oa.attname = 'org_id' and not oa.attisdropped) as has_org
    from pg_constraint fk join pg_class c on c.oid = fk.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral unnest(fk.conkey, fk.confkey) as key_columns(local_attnum, referenced_attnum)
    join pg_attribute a on a.attrelid = c.oid and a.attnum = key_columns.local_attnum
    join pg_attribute referenced on referenced.attrelid = fk.confrelid and referenced.attnum = key_columns.referenced_attnum
    where fk.contype = 'f' and fk.confrelid = 'public.profiles'::regclass and n.nspname = 'public'
      and referenced.attname = 'id'
    order by c.relname, a.attname
  `);
}
