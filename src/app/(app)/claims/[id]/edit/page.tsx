import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaimableCategories, getLedgerContext } from "@/lib/ledger";
import { todayIso } from "@/lib/format";
import { ClaimForm } from "@/components/claim-form";
import { ReceiptGallery } from "@/components/receipt-gallery";
import { updateClaim } from "../../actions";

export default async function EditClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getLedgerContext();
  const supabase = await createClient();
  const [{ data: tx }, { count }, categories] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, category_id, occurred_on, description, amount, memo, no_receipt_reason, status, deleted_at")
      .eq("id", id)
      .eq("ledger_id", ctx.ledgerId)
      .maybeSingle(),
    supabase.from("receipts").select("id", { count: "exact", head: true }).eq("transaction_id", id),
    getClaimableCategories(ctx),
  ]);
  if (!tx || tx.deleted_at || !["pending", "rejected"].includes(tx.status)) notFound();

  return (
    <main className="grid gap-4 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">청구 수정</h1>
        <Link href={`/claims/${id}`} className="text-sm text-muted underline underline-offset-2">
          닫기
        </Link>
      </div>
      {(count ?? 0) > 0 && (
        <section className="grid gap-2">
          <h2 className="text-sm text-muted">첨부된 영수증 ({count}장)</h2>
          <ReceiptGallery transactionId={tx.id} />
        </section>
      )}
      <ClaimForm
        categories={categories}
        today={todayIso()}
        mode={{ kind: "edit", receiptCount: count ?? 0 }}
        action={updateClaim.bind(null, id)}
        defaults={{
          category_id: tx.category_id,
          occurred_on: tx.occurred_on,
          description: tx.description,
          amount: tx.amount,
          memo: tx.memo,
          no_receipt_reason: tx.no_receipt_reason,
        }}
      />
    </main>
  );
}
