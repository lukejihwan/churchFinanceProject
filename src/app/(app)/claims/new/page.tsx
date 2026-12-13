import Link from "next/link";
import { getClaimableCategories, getLedgerContext } from "@/lib/ledger";
import { todayIso } from "@/lib/format";
import { ClaimForm } from "@/components/claim-form";
import { createClaim } from "../actions";

export default async function NewClaimPage() {
  const ctx = await getLedgerContext();
  const categories = await getClaimableCategories(ctx);
  const today = todayIso();

  return (
    <main className="grid gap-4 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">청구하기</h1>
        <Link href="/claims" className="text-sm text-muted underline underline-offset-2">
          닫기
        </Link>
      </div>
      {categories.length === 0 ? (
        <p className="rounded-xl bg-surface px-3 py-6 text-center text-muted">
          청구할 수 있는 항목이 없습니다. 회계담당에게 청구 항목 지정을 요청하세요.
        </p>
      ) : (
        <ClaimForm
          categories={categories}
          today={today}
          mode={{ kind: "new" }}
          action={createClaim}
          defaults={{
            category_id: categories.length === 1 ? categories[0].id : null,
            occurred_on: today,
            description: "",
            amount: null,
            memo: null,
            no_receipt_reason: null,
          }}
        />
      )}
    </main>
  );
}
