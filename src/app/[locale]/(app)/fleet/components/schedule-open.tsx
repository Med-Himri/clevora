"use client";

import { FileTextIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { scheduleUrlAction } from "../actions";

/** Open the tableau d'amortissement of a car (private file, short-lived link). */
export function ScheduleOpen({ vehicleId }: { vehicleId: string }) {
  const t = useTranslations("fleet.finance.schedule");
  const te = useTranslations("errors");
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      data-testid="schedule-open"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const r = await scheduleUrlAction(vehicleId);
          if (r.ok) window.open(r.data, "_blank", "noopener,noreferrer");
          else toast.error(te(r.error));
        })
      }
    >
      <FileTextIcon aria-hidden />
      {t("open")}
    </Button>
  );
}
