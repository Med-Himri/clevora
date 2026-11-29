"use client";

import { IdCardIcon, ShieldBanIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useAgency } from "@/components/app/agency-context";
import { ScanIdButton } from "@/components/app/scan-id-button";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { DateField, PhoneField } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addToBlacklistAction } from "../actions";
import { BLACKLIST_REASONS, type BlacklistReason } from "../schema";

export type BlacklistPrefill = { id_type: "cin" | "passport"; id_number: string; full_name: string; phone: string; client_id: string };

/** « Ajouter à la liste noire »: CIN (or scan), name, why, when, what happened. */
export function BlacklistSheet({ prefill, variant = "primary" }: { prefill?: BlacklistPrefill; variant?: "primary" | "danger-outline" }) {
  const t = useTranslations("blacklist");
  const td = useTranslations("reservations.driver");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const tn = useTranslations("notices");
  const { writable } = useAgency();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [idType, setIdType] = useState<"cin" | "passport">(prefill?.id_type ?? "cin");
  const [idNumber, setIdNumber] = useState(prefill?.id_number ?? "");
  const [fullName, setFullName] = useState(prefill?.full_name ?? "");
  const [phone, setPhone] = useState(prefill?.phone ?? "");
  const [reason, setReason] = useState<BlacklistReason | undefined>();
  const [incidentOn, setIncidentOn] = useState("");
  const [details, setDetails] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const err = (k: string) => (errors[k] ? tv(errors[k]) : undefined);

  const save = () =>
    startTransition(async () => {
      const r = await addToBlacklistAction({
        id_type: idType,
        id_number: idNumber,
        full_name: fullName,
        phone,
        reason: reason as BlacklistReason,
        incident_on: incidentOn,
        details,
        client_id: prefill?.client_id ?? "",
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(te(r.error));
        return;
      }
      toast.success(tn("saved"));
      setOpen(false);
      if (!prefill) {
        setIdNumber("");
        setFullName("");
        setPhone("");
      }
      setReason(undefined);
      setIncidentOn("");
      setDetails("");
      setErrors({});
    });

  return (
    <>
      <Button
        size="lg"
        variant={variant === "primary" ? "default" : "outline"}
        className={variant === "danger-outline" ? "border-destructive/40 text-destructive hover:bg-danger-soft" : undefined}
        onClick={() => setOpen(true)}
        disabled={!writable}
        data-testid="blacklist-add"
      >
        <ShieldBanIcon aria-hidden />
        {t("add")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("addTitle")}</DialogTitle>
            <DialogDescription>{t("addHint")}</DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 flex-col gap-4">
            {prefill ? null : (
              <ScanIdButton
                className="self-start"
                onResult={(d) => {
                  setIdType(d.id_type);
                  setIdNumber(d.id_number);
                  if (d.full_name) setFullName(d.full_name);
                  toast.success(td("scanned"));
                }}
              />
            )}
            <ChoiceChips
              name="bl-id-type"
              label={td("idType")}
              value={idType}
              onChange={setIdType}
              className="grid-cols-2"
              options={[
                { value: "cin", label: td("cin"), icon: <IdCardIcon className="size-4" aria-hidden /> },
                { value: "passport", label: td("passport"), icon: <IdCardIcon className="size-4" aria-hidden /> },
              ]}
            />
            <Field id="bl-id" label={idType === "passport" ? td("passportNumber") : td("cinNumber")} error={err("id_number")}>
              <Input
                id="bl-id"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="text-lg font-semibold uppercase tracking-wide"
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                aria-invalid={errors.id_number ? true : undefined}
              />
            </Field>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Field id="bl-name" label={td("fullName")} error={err("full_name")}>
                <Input id="bl-name" value={fullName} onChange={(e) => setFullName(e.target.value)} aria-invalid={errors.full_name ? true : undefined} />
              </Field>
              <Field id="bl-phone" label={td("phone")} error={err("phone")}>
                <PhoneField id="bl-phone" value={phone} onChange={setPhone} />
              </Field>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{t("reason")}</span>
              <ChoiceChips
                name="bl-reason"
                label={t("reason")}
                value={reason}
                onChange={setReason}
                className="grid-cols-2 sm:grid-cols-3"
                options={BLACKLIST_REASONS.map((r) => ({ value: r, label: t(`reasons.${r}`) }))}
              />
              {errors.reason ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {t("reasonRequired")}
                </p>
              ) : null}
            </div>
            <Field id="bl-date" label={t("incidentOn")} error={err("incident_on")}>
              <DateField id="bl-date" value={incidentOn} onChange={setIncidentOn} />
            </Field>
            <Field id="bl-details" label={t("details")} error={err("details")}>
              <Textarea id="bl-details" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t("detailsPlaceholder")} />
            </Field>
          </div>
          <DialogFooter>
            <Button size="lg" variant="destructive" onClick={save} disabled={pending} data-testid="blacklist-save">
              <ShieldBanIcon aria-hidden />
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
