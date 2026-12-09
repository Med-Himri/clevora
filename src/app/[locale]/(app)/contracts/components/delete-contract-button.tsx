"use client";

import { Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useAgency } from "@/components/app/agency-context";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useRouter } from "@/i18n/navigation";
import { deleteReservationAction } from "../../reservations/actions";

/** « Supprimer » a contract (admins), with a confirmation. */
export function DeleteContractButton({ id, contract }: { id: string; contract: string }) {
  const t = useTranslations("reservations.actions");
  const te = useTranslations("errors");
  const router = useRouter();
  const { writable, role } = useAgency();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  if (role !== "admin") return null;
  return (
    <>
      <Button size="lg" variant="ghost" className="text-destructive" disabled={!writable || pending} onClick={() => setOpen(true)} data-testid="delete-contract">
        <Trash2Icon aria-hidden />
        {t("delete")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("deleteTitle", { contract })}
        description={t("deleteBody")}
        confirmLabel={t("deleteConfirm")}
        confirmIcon={<Trash2Icon aria-hidden />}
        destructive
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const res = await deleteReservationAction(id);
            if (!res.ok) return void toast.error(te(res.error));
            toast.success(t("deleted"));
            router.push("/contracts");
          })
        }
      />
    </>
  );
}
