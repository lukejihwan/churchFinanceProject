import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, getKinds, requireTreasurerPage } from "@/lib/ledger";
import { TransactionForm } from "@/components/transaction-form";
import { DeleteButton } from "@/components/delete-button";
import { deleteTransaction, updateTransaction } from "../actions";

export default async function EditTransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTreasurerPage();
  const supabase = await createClient();
  const [{ data: tx }, kinds, categories] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, kind, direction, category_id, amount, description, memo, occurred_on, deleted_at")
      .eq("id", id)
      .eq("ledger_id", ctx.ledgerId)
      .maybeSingle(),
    getKinds(),
    getCategoryPaths(ctx.ledgerId),
  ]);
  if (!tx || tx.deleted_at) notFound();

  const month = (tx.occurred_on as string).slice(0, 7);

  return (
    <main className="grid gap-4 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">거래 수정</h1>
        <Link href={`/?m=${month}`} className="text-sm text-muted underline underline-offset-2">
          닫기
        </Link>
      </div>
      <TransactionForm
        kinds={kinds}
        categories={categories}
        defaults={{
          kind: tx.kind,
          direction: tx.direction,
          category_id: tx.category_id,
          amount: tx.amount,
          description: tx.description,
          memo: tx.memo,
          occurred_on: tx.occurred_on,
        }}
        action={updateTransaction.bind(null, tx.id)}
        submitLabel="수정 저장"
      />
      <DeleteButton action={deleteTransaction.bind(null, tx.id, month)} />
    </main>
  );
}
