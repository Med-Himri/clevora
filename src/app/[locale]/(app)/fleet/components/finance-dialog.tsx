"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileTextIcon, LoaderIcon, PencilIcon, PlusIcon, SaveIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { useAgency } from "@/components/app/agency-context";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, fieldAria } from "@/components/ui/field";
import { DateField, MoneyField } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { financeSchema, type FinanceInput } from "@/lib/fleet/finance";
import { formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/browser";
import { deleteFinanceAction, readScheduleAction, saveFinanceAction } from "../actions";

/** "Achat et crédit" of a car (admins). */
/** Phone photos are big: a sharp JPEG of 2000 px is enough to read every line. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("jpeg"))), "image/jpeg", 0.85));
}

export function FinanceDialog({ vehicleId, label, defaults, schedulePath }: { vehicleId: string; label: string; defaults: FinanceInput | null; schedulePath: string | null }) {
  const t = useTranslations("fleet.finance");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const { writable, id: agencyId } = useAgency();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<FinanceInput, unknown, z.output<typeof financeSchema>>({
    resolver: zodResolver(financeSchema),
    defaultValues: defaults ?? { purchase_date: "", purchase_price: null, mode: "credit", down_payment: null, monthly_payment: null, months: null, first_payment_on: "", lender: "" },
  });
  const { errors } = form.formState;
  const [mode, monthly, months, down] = useWatch({ control: form.control, name: ["mode", "monthly_payment", "months", "down_payment"] });
  // Tableau d'amortissement: uploaded as soon as it is chosen, read by the AI (photos), saved with the credit.
  const fileInput = useRef<HTMLInputElement>(null);
  const [schedule, setSchedule] = useState<{ path: string | null; name: string | null }>({ path: schedulePath, name: null });
  const [reading, setReading] = useState(false);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const pdf = file.type === "application/pdf";
    if (!pdf && !file.type.startsWith("image/")) return void toast.error(t("schedule.wrongType"));
    setReading(true);
    try {
      const body = pdf ? file : await shrink(file);
      if (body.size > 10 * 1024 * 1024) return void toast.error(t("schedule.tooBig"));
      const path = `${agencyId}/charges/credit/${vehicleId}/${Date.now()}.${pdf ? "pdf" : "jpg"}`;
      const { error } = await createClient().storage.from("agency-docs").upload(path, body, { contentType: pdf ? "application/pdf" : "image/jpeg" });
      if (error) return void toast.error(te("unknown"));
      setSchedule({ path, name: file.name });
      if (pdf) return void toast.success(t("schedule.addedPdf"));
      const r = await readScheduleAction(vehicleId, path);
      if (!r.ok) return void toast.warning(te(r.error));
      const f = r.data;
      form.setValue("mode", "credit", { shouldDirty: true });
      if (f.monthly_payment) form.setValue("monthly_payment", f.monthly_payment, { shouldDirty: true });
      if (f.months) form.setValue("months", f.months, { shouldDirty: true });
      if (f.first_payment_on) form.setValue("first_payment_on", f.first_payment_on, { shouldDirty: true });
      if (f.lender) form.setValue("lender", f.lender, { shouldDirty: true });
      if (f.financed && !form.getValues("purchase_price")) form.setValue("purchase_price", f.financed, { shouldDirty: true });
      if (f.first_payment_on && !form.getValues("purchase_date")) {
        const [y, m] = f.first_payment_on.split("-").map(Number);
        form.setValue("purchase_date", `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}-${f.first_payment_on.slice(8)}`, { shouldDirty: true });
      }
      toast.success(t("schedule.read"));
    } catch {
      toast.error(te("unknown"));
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const creditTotal = mode === "credit" && monthly && months ? (down ?? 0) + monthly * months : null;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const r = await saveFinanceAction(vehicleId, form.getValues(), schedule.path !== schedulePath ? schedule.path : undefined);
      if (!r.ok) {
        for (const [k, v] of Object.entries(r.fieldErrors ?? {})) form.setError(k as keyof FinanceInput, { message: v });
        return void toast.error(te(r.error));
      }
      toast.success(t("saved"));
      setOpen(false);
    }),
  );
  const remove = () =>
    startTransition(async () => {
      const r = await deleteFinanceAction(vehicleId);
      if (!r.ok) return void toast.error(te(r.error));
      toast.success(t("removed"));
      form.reset({ purchase_date: "", purchase_price: null, mode: "credit", down_payment: null, monthly_payment: null, months: null, first_payment_on: "", lender: "" });
      setOpen(false);
    });

  const money = (name: "purchase_price" | "down_payment" | "monthly_payment", id: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => <MoneyField value={field.value ?? null} onChange={field.onChange} onBlur={field.onBlur} {...fieldAria(id, errors[name]?.message)} />}
    />
  );

  return (
    <>
      <Button variant={defaults ? "outline" : "default"} onClick={() => setOpen(true)} disabled={!writable}>
        {defaults ? <PencilIcon aria-hidden /> : <PlusIcon aria-hidden />}
        {defaults ? t("edit") : t("add")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tc("close")} className="sm:max-w-2xl" data-testid="finance-dialog">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{label}</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <div className="flex flex-col gap-2 rounded-xl border-2 border-dashed p-3 sm:col-span-2" data-testid="schedule-box">
              <span className="flex items-center gap-2 font-semibold">
                <FileTextIcon className="size-5 text-muted-foreground" aria-hidden />
                {t("schedule.title")}
              </span>
              <p className="text-sm text-muted-foreground">{t("schedule.hint")}</p>
              <input
                ref={fileInput}
                id="fin-schedule"
                type="file"
                accept="image/*,application/pdf"
                className="sr-only"
                aria-label={t("schedule.choose")}
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant={schedule.path ? "outline" : "default"} disabled={reading} onClick={() => fileInput.current?.click()}>
                  {reading ? <LoaderIcon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
                  {reading ? t("schedule.reading") : schedule.path ? t("schedule.replace") : t("schedule.choose")}
                </Button>
                {schedule.path ? (
                  <>
                    <span className="min-w-0 truncate text-sm" data-testid="schedule-name">{schedule.name ?? t("schedule.saved")}</span>
                    <Button type="button" variant="ghost" size="icon" aria-label={t("schedule.remove")} onClick={() => setSchedule({ path: null, name: null })}>
                      <XIcon aria-hidden />
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
            <Field id="fin-date" label={t("purchaseDate")} error={errors.purchase_date?.message}>
              <Controller control={form.control} name="purchase_date" render={({ field }) => <DateField value={field.value} onChange={field.onChange} onBlur={field.onBlur} {...fieldAria("fin-date", errors.purchase_date?.message)} />} />
            </Field>
            <Field id="fin-price" label={t("purchasePrice")} error={errors.purchase_price?.message}>
              {money("purchase_price", "fin-price")}
            </Field>
            <div className="sm:col-span-2">
              <Controller
                control={form.control}
                name="mode"
                render={({ field }) => (
                  <ChoiceChips
                    name="fin-mode"
                    label={t("mode")}
                    value={field.value}
                    onChange={field.onChange}
                    options={[
                      { value: "credit", label: t("credit") },
                      { value: "cash", label: t("cash") },
                    ]}
                  />
                )}
              />
            </div>
            {mode === "credit" ? (
              <>
                <Field id="fin-down" label={t("downPayment")} error={errors.down_payment?.message}>
                  {money("down_payment", "fin-down")}
                </Field>
                <Field id="fin-monthly" label={t("creditPerMonth")} error={errors.monthly_payment?.message}>
                  {money("monthly_payment", "fin-monthly")}
                </Field>
                <Field id="fin-months" label={t("months")} error={errors.months?.message}>
                  <Controller
                    control={form.control}
                    name="months"
                    render={({ field }) => (
                      <Input
                        inputMode="numeric"
                        dir="ltr"
                        value={field.value ?? ""}
                        onChange={(e) => {
                          const d = e.target.value.replace(/\D/g, "").slice(0, 3);
                          field.onChange(d ? Number(d) : null);
                        }}
                        onBlur={field.onBlur}
                        {...fieldAria("fin-months", errors.months?.message)}
                      />
                    )}
                  />
                </Field>
                <Field id="fin-first" label={t("firstPayment")} error={errors.first_payment_on?.message}>
                  <Controller control={form.control} name="first_payment_on" render={({ field }) => <DateField value={field.value} onChange={field.onChange} onBlur={field.onBlur} {...fieldAria("fin-first", errors.first_payment_on?.message)} />} />
                </Field>
                <Field id="fin-lender" label={t("lender")} className="sm:col-span-2">
                  <Input id="fin-lender" maxLength={120} placeholder={t("lenderPlaceholder")} {...form.register("lender")} />
                </Field>
                {creditTotal ? (
                  <p className="rounded-lg bg-muted px-3 py-2 text-sm sm:col-span-2" data-testid="finance-total">
                    {t("creditTotal", { total: formatMoney(creditTotal) })}
                  </p>
                ) : null}
              </>
            ) : null}
            <p className="text-sm text-muted-foreground sm:col-span-2">{t("noDoubleCount")}</p>
            <DialogFooter className="gap-2 sm:col-span-2">
              {defaults ? (
                <Button type="button" variant="outline" onClick={remove} disabled={pending} className="sm:me-auto">
                  <Trash2Icon aria-hidden />
                  {t("remove")}
                </Button>
              ) : null}
              <Button type="submit" size="lg" disabled={pending}>
                <SaveIcon aria-hidden />
                {t("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
