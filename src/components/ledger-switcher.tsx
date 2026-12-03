"use client";

import type { LedgerSummary } from "@/lib/ledger";
import { selectLedger } from "@/app/(app)/ledger-actions";

// 볼 수 있는 부서가 둘 이상일 때만 보이는 부서 선택
export function LedgerSwitcher({ ledgers, currentId }: { ledgers: LedgerSummary[]; currentId: string }) {
  return (
    <form action={selectLedger}>
      <label className="sr-only" htmlFor="ledger-switch">
        부서 선택
      </label>
      <select
        id="ledger-switch"
        name="ledger_id"
        defaultValue={currentId}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="max-w-[12rem] truncate rounded-lg border border-line bg-surface px-2 py-1 text-base font-bold"
      >
        {ledgers.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </form>
  );
}
