import { PageHeader } from "@playaos/ui";
import { readAdminShifts } from "@/lib/playaos/admin-operations";
import { ShiftTable } from "./_components/shift-table";
export const dynamic = "force-dynamic";
export default async function AdminShiftsPage() {
  const shifts = await readAdminShifts();
  const memberById: Record<string, { name: string | null }> = {};
  for (const shift of shifts)
    for (const signup of shift.shiftSignups)
      if (signup.member) memberById[signup.userId] = { name: signup.member.name };
  return (
    <div>
      <PageHeader title="Shifts" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <ShiftTable shifts={shifts} memberById={memberById} />
    </div>
  );
}
