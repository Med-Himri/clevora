"use client";

import { ShieldCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useAgency } from "@/components/app/agency-context";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { removeFromBlacklistAction } from "../actions";

/** Admins: take someone off the list, after a confirmation. */
export function BlacklistRemove({ id, name }: { id: string; name: string }) {
  const t = useTranslations("blacklist");
  const te = useTranslations("errors");
  const tn = useTranslations("notices");
  const { writable } = useAgency();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={!writable} title={t("remove")} className="max-lg:size-11 max-lg:px-0" data-testid="blacklist-remove">
        <ShieldCheckIcon aria-hidden />
        <span className="max-lg:sr-only">{t("remove")}</span>
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("removeTitle", { name })}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        confirmIcon={<ShieldCheckIcon aria-hidden />}
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const r = await removeFromBlacklistAction(id);
            setOpen(false);
            if (r.ok) toast.success(tn("saved"));
            else toast.error(te(r.error));
          })
        }
      />
    </>
  );
}
