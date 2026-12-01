"use client";

import { FileBadgeIcon, PlusIcon, SaveIcon, WrenchIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useAgency } from "@/components/app/agency-context";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { DateField, MoneyField } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { dayKey } from "@/lib/format";
import { addLogbookEntryAction } from "../actions";
import { ADMIN_KINDS, UPKEEP_KINDS } from "../schema";

/** One year later, minus a day: 01/12/2026 → 30/11/2027. */
function oneYearAfter(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** « Ajouter un papier » (du → au, assureur, n°) or « Ajouter un entretien » (date, km, garage). */
export function LogbookEntrySheet({ vehicleId, section, currentKm }: { vehicleId: string; section: "admin" | "upkeep"; currentKm: number }) {
  const t = useTranslations("logbook");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const tn = useTranslations("notices");
  const { writable, role } = useAgency();
  const isAdmin = role === "admin";
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<string | undefined>();
  const [date, setDate] = useState(dayKey(new Date()));
  const [endsOn, setEndsOn] = useState(section === "admin" ? oneYearAfter(dayKey(new Date())) : "");
  const [km, setKm] = useState(section === "upkeep" ? String(currentKm) : "");
  const [provider, setProvider] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const err = (k: string) => (errors[k] ? tv(errors[k]) : undefined);
  const papers = section === "admin";
  const kinds = papers ? ADMIN_KINDS : UPKEEP_KINDS;

  // A paper usually lasts one year: « au » follows « du » (it can still be changed)
  const onDate = (v: string) => {
    const followed = !endsOn || endsOn === oneYearAfter(date);
    setDate(v);
    if (papers && followed && /^\d{4}-\d{2}-\d{2}$/.test(v)) setEndsOn(oneYearAfter(v));
  };

  const save = () =>
    startTransition(async () => {
      const r = await addLogbookEntryAction({
        vehicle_id: vehicleId,
        section,
        kind: kind ?? "",
        date,
        ends_on: endsOn,
        km,
        provider,
        reference,
        note,
        amount: isAdmin ? amount : null,
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(te(r.error));
        return;
      }
      toast.success(tn("saved"));
      setOpen(false);
      setKind(undefined);
      setEndsOn(papers ? oneYearAfter(date) : "");
      setProvider("");
      setReference("");
      setNote("");
      setAmount(null);
      setErrors({});
    });

  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)} disabled={!writable} data-testid={papers ? "add-paper" : "add-upkeep"}>
        <PlusIcon aria-hidden />
        {papers ? t("addPaper") : t("addUpkeep")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {papers ? <FileBadgeIcon className="size-5" aria-hidden /> : <WrenchIcon className="size-5" aria-hidden />}
              {papers ? t("addPaper") : t("addUpkeep")}
            </DialogTitle>
            <DialogDescription>{papers ? t("addPaperHint") : t("addUpkeepHint")}</DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{t("type")}</span>
              <ChoiceChips
                name="logbook-kind"
                label={t("type")}
                value={kind}
                onChange={setKind}
                className="grid-cols-2 sm:grid-cols-3"
                options={kinds.map((k) => ({ value: k, label: t(papers ? `papers.${k}` : `upkeep.${k}`) }))}
              />
              {errors.kind ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {t("typeRequired")}
                </p>
              ) : null}
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <Field id="lb-date" label={papers ? t("from") : t("date")} error={err("date")}>
                <DateField id="lb-date" value={date} onChange={onDate} />
              </Field>
              {papers ? (
                <Field id="lb-end" label={t("to")} error={err("ends_on")}>
                  <DateField id="lb-end" value={endsOn} onChange={setEndsOn} />
                </Field>
              ) : (
                <Field id="lb-km" label={t("km")} error={err("km")}>
                  <Input id="lb-km" inputMode="numeric" dir="ltr" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d]/g, ""))} />
                </Field>
              )}
            </div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Field id="lb-provider" label={papers ? (kind === "assurance" ? t("insurer") : t("organisation")) : t("garage")} error={err("provider")}>
                <Input id="lb-provider" value={provider} onChange={(e) => setProvider(e.target.value)} />
              </Field>
              {papers ? (
                <Field id="lb-ref" label={kind === "assurance" ? t("policy") : t("reference")} error={err("reference")}>
                  <Input id="lb-ref" dir="ltr" value={reference} onChange={(e) => setReference(e.target.value)} />
                </Field>
              ) : null}
            </div>
            {isAdmin ? (
              <Field id="lb-amount" label={t("amountPaid")} hint={t("amountHint")} error={err("amount")}>
                <MoneyField id="lb-amount" value={amount} onChange={setAmount} />
              </Field>
            ) : null}
            <Field id="lb-note" label={t("note")} error={err("note")}>
              <Textarea id="lb-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={papers ? "" : t("notePlaceholder")} />
            </Field>
          </div>
          <DialogFooter>
            <Button size="lg" onClick={save} disabled={pending} data-testid="logbook-save">
              <SaveIcon aria-hidden />
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
