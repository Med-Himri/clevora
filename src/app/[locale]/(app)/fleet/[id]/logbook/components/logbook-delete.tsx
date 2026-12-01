"use client";

import { Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteLogbookEntryAction } from "../actions";

/** Admins: remove a line of the cahier (and the expense it created). */
export function LogbookDelete({ id, label }: { id: string; label: string }) {
  const t = useTranslations("logbook");
  const te = useTranslations("errors");
  const tn = useTranslations("notices");
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={() => setOpen(true)} aria-label={t("deleteLine", { what: label })} title={t("deleteLine", { what: label })}>
        <Trash2Icon aria-hidden />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("deleteTitle")}
        description={t("deleteBody")}
        confirmLabel={t("delete")}
        confirmIcon={<Trash2Icon aria-hidden />}
        destructive
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const r = await deleteLogbookEntryAction(id);
            setOpen(false);
            if (r.ok) toast.success(tn("saved"));
            else toast.error(te(r.error));
          })
        }
      />
    </>
  );
}
