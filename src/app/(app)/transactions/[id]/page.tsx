import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, getKinds, requireTreasurerPage } from "@/lib/ledger";
import { TransactionForm } from "@/components/transaction-form";
import { DeleteButton } from "@/components/delete-button";
import { ReceiptGallery } from "@/components/receipt-gallery";
import { ReceiptAdder } from "@/components/receipt-adder";
import { deleteTransaction, deleteTransactionReceipt, updateTransaction } from "../actions";

export default async function EditTransactionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { id } = await params;
  const { error, notice } = await searchParams;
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
      {error && (
        <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && !error && (
        <p role="status" className="rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          {notice}
        </p>
      )}
      <section className="grid gap-2">
        <h2 className="font-semibold">영수증</h2>
        <ReceiptGallery transactionId={tx.id} deleteAction={deleteTransactionReceipt} />
        <ReceiptAdder ledgerId={ctx.ledgerId} transactionId={tx.id} />
        <p className="text-xs text-muted">영수증은 필요 시 언제든 추가하거나 삭제할 수 있습니다.</p>
      </section>
      <DeleteButton action={deleteTransaction.bind(null, tx.id, month)} />
    </main>
  );
}
