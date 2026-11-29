import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Shown the moment a page is tapped, while its data loads: the shape of a page
 * (title, a bar, a list), so the app answers at once instead of seeming frozen.
 */
export default async function Loading() {
  const t = await getTranslations("common");
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite" data-testid="page-loading">
      <span className="sr-only">{t("loading")}</span>
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-4 w-60 max-w-[60vw]" />
        </div>
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="overflow-hidden rounded-xl border bg-card">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b px-3 py-3 last:border-b-0">
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
