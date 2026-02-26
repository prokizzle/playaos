import { createClient } from "@supabase/supabase-js";

import { readFileSync } from "node:fs";

// Load .env.local
const envFile = readFileSync(".env.local", "utf-8");
for (const line of envFile.split("\n")) {
  const match = line.match(/^([^#=]+)=(.*)$/);
  if (match) {
    process.env[match[1].trim()] = match[2].trim();
  }
}

const email = process.argv[2];
if (!email) {
  process.exit(1);
}

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!key) {
  process.exit(1);
}

const supabase = createClient(url, key);

async function main() {
  const { data, error } = await supabase
    .from("profiles")
    .update({ role: "admin", status: "active" })
    .eq("email", email)
    .select("id, name, email, role, status");

  if (error) {
    process.exit(1);
  }

  if (!data || data.length === 0) {
    process.exit(1);
  }
}

main();
