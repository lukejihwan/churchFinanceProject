import Link from "next/link";
import { getCategoryPaths, getKinds, requireTreasurerPage } from "@/lib/ledger";
import { todayIso } from "@/lib/format";
import { TransactionForm } from "@/components/transaction-form";
import { createTransaction } from "../actions";

export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const ctx = await requireTreasurerPage();
  const [kinds, categories] = await Promise.all([getKinds(), getCategoryPaths(ctx.ledgerId)]);

  return (
    <main className="grid gap-4 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">거래 입력</h1>
        <Link href="/" className="text-sm text-muted underline underline-offset-2">
          닫기
        </Link>
      </div>
      {saved && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          저장했습니다. 다음 거래를 입력하세요.
        </p>
      )}
      <TransactionForm
        kinds={kinds}
        categories={categories}
        defaults={{
          kind: "expense",
          direction: "out",
          category_id: null,
          amount: null,
          description: "",
          memo: null,
          occurred_on: todayIso(),
        }}
        action={createTransaction}
        submitLabel="저장"
        showSaveAndContinue
        withReceipts
      />
    </main>
  );
}
