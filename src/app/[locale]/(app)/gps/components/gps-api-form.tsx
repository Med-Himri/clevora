"use client";

import { CheckCircle2Icon, KeyRoundIcon, PlugZapIcon, SaveIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useAgency } from "@/components/app/agency-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { GpsProvider } from "@/lib/gps/providers";
import { removeGpsApiAction, saveGpsApiAction, testGpsApiAction, type GpsTestResult } from "../actions";

const PLACEHOLDER: Record<GpsProvider, string> = {
  traccar: "http://41.92.3.4:8082",
  gpswox: "https://gpsmaster.ma",
  wialon: "https://hst-api.wialon.com",
};

/**
 * Paramètres → GPS → Connexion API: the platform's system, the API address, and
 * the key. The key is write-only: once saved it is never shown again (it lives in
 * the encrypted vault and only the server uses it).
 */
export function GpsApiForm({
  values,
}: {
  values: { provider: GpsProvider | null; api_url: string; username: string; hasKey: boolean; lastOkAt: string | null; lastError: string | null };
}) {
  const t = useTranslations("gps.api");
  const tv = useTranslations("validation");
  const te = useTranslations("errors");
  const tn = useTranslations("notices");
  const { writable } = useAgency();
  const [provider, setProvider] = useState<GpsProvider | undefined>(values.provider ?? undefined);
  const [apiUrl, setApiUrl] = useState(values.api_url);
  const [username, setUsername] = useState(values.username);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(values.hasKey);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [test, setTest] = useState<GpsTestResult | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const saved = Boolean(values.provider);
  const err = (k: string) => (errors[k] ? tv(errors[k]) : undefined);

  const save = () =>
    startTransition(async () => {
      const r = await saveGpsApiAction({ provider: provider as GpsProvider, api_url: apiUrl, username, key });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(te(r.error));
        return;
      }
      setErrors({});
      if (key) setHasKey(true);
      setKey("");
      toast.success(tn("saved"));
      // Check it at once
      const tr = await testGpsApiAction();
      if (tr.ok) setTest(tr.data);
    });

  const runTest = () =>
    startTransition(async () => {
      const r = await testGpsApiAction();
      if (r.ok) setTest(r.data);
      else toast.error(te(r.error));
    });

  return (
    <div className="flex flex-col gap-5" data-testid="gps-api-form">
      <div className="flex flex-col gap-1">
        <h3 className="flex items-center gap-2 text-base font-bold">
          <PlugZapIcon className="size-5 text-muted-foreground" aria-hidden />
          {t("title")}
        </h3>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t("provider")}</span>
        <ChoiceChips
          name="gps-provider"
          label={t("provider")}
          value={provider}
          onChange={setProvider}
          className="grid-cols-1 sm:grid-cols-3"
          options={(["traccar", "gpswox", "wialon"] as const).map((p) => ({ value: p, label: t(`providers.${p}`), description: t(`providersHint.${p}`) }))}
        />
        {errors.provider ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t("providerRequired")}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">{t("whichProvider")}</p>
      </div>

      <Field id="gps-api-url" label={t("url")} hint={t("urlHint")} error={err("api_url")}>
        <Input
          dir="ltr"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          placeholder={PLACEHOLDER[provider ?? "traccar"]}
          value={apiUrl}
          onChange={(e) => setApiUrl(e.target.value)}
          {...fieldAria("gps-api-url", err("api_url"), true)}
        />
      </Field>
      {/^http:\/\//i.test(apiUrl.trim()) || /^(\d{1,3}\.){3}\d{1,3}/.test(apiUrl.trim()) ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden />
          {t("httpWarning")}
        </Alert>
      ) : null}

      {provider === "traccar" ? (
        <Field id="gps-api-user" label={t("username")} hint={t("usernameHint")} error={err("username")}>
          <Input autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} {...fieldAria("gps-api-user", err("username"), true)} />
        </Field>
      ) : null}

      <Field id="gps-api-key" label={provider === "traccar" && username ? t("password") : t("key")} hint={hasKey ? t("keyKept") : t("keyHint")} error={err("key")}>
        <Input
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          placeholder={hasKey ? "••••••••••••" : ""}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          {...fieldAria("gps-api-key", err("key"), true)}
        />
      </Field>
      {hasKey ? (
        <p className="flex items-center gap-2 text-sm text-success" data-testid="gps-key-saved">
          <KeyRoundIcon className="size-4" aria-hidden />
          {t("keySaved")}
        </p>
      ) : null}

      {test ? (
        test.ok ? (
          <Alert variant="success" data-testid="gps-test-ok">
            <CheckCircle2Icon aria-hidden />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">{t("testOk", { boxes: test.boxes, matched: test.matched })}</p>
              {test.unmatched.length ? <p className="text-sm">{t("unmatched", { names: test.unmatched.join(", ") })}</p> : null}
            </div>
          </Alert>
        ) : (
          <Alert variant="danger" data-testid="gps-test-error">
            <TriangleAlertIcon aria-hidden />
            {t(`errors.${test.error}`)}
          </Alert>
        )
      ) : values.lastError && saved ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden />
          {t(`errors.${values.lastError}` as "errors.unreachable")}
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" onClick={save} disabled={pending || !writable} data-testid="gps-api-save">
          <SaveIcon aria-hidden />
          {t("save")}
        </Button>
        {saved ? (
          <>
            <Button type="button" variant="outline" size="lg" onClick={runTest} disabled={pending} data-testid="gps-api-test">
              <PlugZapIcon aria-hidden />
              {t("test")}
            </Button>
            <Button type="button" variant="ghost" size="lg" className="text-destructive" onClick={() => setConfirm(true)} disabled={pending || !writable}>
              <Trash2Icon aria-hidden />
              {t("remove")}
            </Button>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("removeTitle")}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        confirmIcon={<Trash2Icon aria-hidden />}
        destructive
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const r = await removeGpsApiAction();
            setConfirm(false);
            if (r.ok) {
              toast.success(tn("saved"));
              setProvider(undefined);
              setApiUrl("");
              setUsername("");
              setHasKey(false);
              setTest(null);
            } else toast.error(te(r.error));
          })
        }
      />
    </div>
  );
}
