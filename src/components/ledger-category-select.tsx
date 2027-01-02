"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { withLedgerFilter } from "@/lib/ledger-filter";

export function LedgerCategorySelect({
  value,
  options,
  periodHref,
  statsYear,
}: {
  value: string;
  options: { id: string; label: string }[];
  periodHref: string;
  statsYear: number | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(value);

  return (
    <div className="grid w-full shrink-0 gap-1.5 sm:w-[360px]">
      <label htmlFor="ledger-category-filter" className="text-xs font-semibold text-muted">
        항목
      </label>
      <select
        id="ledger-category-filter"
        className="field min-h-11 max-w-full"
        aria-busy={pending}
        value={optimistic}
        onChange={(e) => {
          const next = e.currentTarget.value;
          startTransition(() => {
            setOptimistic(next);
            router.push(withLedgerFilter(periodHref, next || null, statsYear), { scroll: false });
          });
        }}
      >
        <option value="">전체 항목</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
