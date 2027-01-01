import { toBusinessDateString } from "@ald/domain";

import { AttendanceWorkspace } from "@/app/dashboard/attendance-workspace";
import { getAttendanceFilterOptions } from "@/server/attendance-service";

import { requirePageActor } from "../page-access";

export default async function AttendancePage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);
  const month = toBusinessDateString(new Date()).slice(0, 7);
  const initialOptions = await getAttendanceFilterOptions(actor, month);

  return (
    <AttendanceWorkspace
      canOverridePenalty={actor.role === "GENERAL_MANAGER"}
      initialOptions={initialOptions}
    />
  );
}
