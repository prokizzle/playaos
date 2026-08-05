import { customType } from "drizzle-orm/pg-core";

/** pgvector storage fixed to the measured PLA-1018 embedding width. */
export const vector512 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "extensions.vector(512)";
  },
  toDriver(value) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    return value.slice(1, -1).split(",").map(Number);
  },
});
