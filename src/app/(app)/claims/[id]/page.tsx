import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";
import { formatDayLabel, formatWon } from "@/lib/format";
import { CLAIM_STATUS, type ClaimStatus } from "@/lib/claims";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ReceiptAdder } from "@/components/receipt-adder";
import { cancelClaim, deleteReceipt } from "../actions";

type Receipt = {
  id: string;
  receipt_no: number;
  fiscal_year: number;
  storage_path: string;
  file_name: string | null;
  content_type: string | null;
};

export default async function ClaimDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const ctx = await getLedgerContext();
  const supabase = await createClient();

  const [{ data: tx }, { data: receiptData }] = await Promise.all([
    supabase
      .from("transactions")
      .select(
        "id, ledger_id, description, amount, memo, occurred_on, posted_on, status, review_note, no_receipt_reason, created_by, deleted_at, category_id, creator:profiles!transactions_created_by_fkey(name), payee:profiles!transactions_payee_id_fkey(name)",
      )
      .eq("id", id)
      .eq("ledger_id", ctx.ledgerId)
      .maybeSingle(),
    supabase
      .from("receipts")
      .select("id, receipt_no, fiscal_year, storage_path, file_name, content_type")
      .eq("transaction_id", id)
      .order("receipt_no"),
  ]);
  if (!tx || tx.deleted_at) notFound();

  const receipts = (receiptData ?? []) as Receipt[];
  const { data: signed } = receipts.length
    ? await supabase.storage.from("receipts").createSignedUrls(receipts.map((r) => r.storage_path), 60 * 60)
    : { data: [] };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const { data: cat } = tx.category_id
    ? await supabase.from("category_paths").select("path").eq("id", tx.category_id).maybeSingle()
    : { data: null };

  const status = tx.status as ClaimStatus;
  const editable = status === "pending" || status === "rejected";
  const mine = tx.created_by === ctx.userId;
  const canEdit = editable && (mine || isTreasurer(ctx.role));
  const canAddReceipt = (editable && mine) || isTreasurer(ctx.role);
  const creator = (tx.creator as unknown as { name: string } | null)?.name;
  const payee = (tx.payee as unknown as { name: string } | null)?.name;

  return (
    <main className="grid gap-5 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">청구 상세</h1>
        <Link href="/claims" className="text-sm text-muted underline underline-offset-2">
          청구 목록
        </Link>
      </div>

      {error && (
        <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {ok && !error && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          {ok}
        </p>
      )}

      <section className="grid gap-3 rounded-xl bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <span className="text-lg font-semibold">{tx.description}</span>
            <span className="text-sm text-muted">{(cat?.path ?? "").split("/").slice(1).join(" › ")}</span>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm ${CLAIM_STATUS[status].className}`}>
            {CLAIM_STATUS[status].label}
          </span>
        </div>
        <strong className="num text-2xl">{formatWon(tx.amount)}</strong>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">사용일</dt>
          <dd>{formatDayLabel(tx.occurred_on)}</dd>
          {status === "completed" && tx.posted_on && (
            <>
              <dt className="text-muted">이체일</dt>
              <dd>{formatDayLabel(tx.posted_on)}</dd>
            </>
          )}
          <dt className="text-muted">돈 받을 사람</dt>
          <dd>{payee}</dd>
          {creator && creator !== payee && (
            <>
              <dt className="text-muted">입력한 사람</dt>
              <dd>{creator} (대신 입력)</dd>
            </>
          )}
          {tx.memo && (
            <>
              <dt className="text-muted">메모</dt>
              <dd>{tx.memo}</dd>
            </>
          )}
        </dl>
        {status === "rejected" && tx.review_note && (
          <p className="rounded-[10px] bg-danger/10 px-3 py-2 text-sm text-danger">
            반려 사유: {tx.review_note}
            {mine && " · 고쳐서 다시 저장하면 승인 대기로 돌아갑니다."}
          </p>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="font-semibold">영수증</h2>
        {tx.no_receipt_reason && (
          <p className="rounded-[10px] border border-line px-3 py-2 text-sm">영수증 없음 · {tx.no_receipt_reason}</p>
        )}
        {receipts.length === 0 && !tx.no_receipt_reason && <p className="text-sm text-muted">첨부된 영수증이 없습니다.</p>}
        {receipts.length > 0 && (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {receipts.map((r) => {
              const url = urlOf.get(r.storage_path);
              const isImage = (r.content_type ?? "").startsWith("image/");
              return (
                <li key={r.id} className="grid gap-1 overflow-hidden rounded-xl bg-surface p-2">
                  <a href={url} target="_blank" rel="noreferrer" className="block">
                    {isImage && url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt={`증빙 ${r.receipt_no}`} className="aspect-[3/4] w-full rounded-lg bg-bg object-cover" />
                    ) : (
                      <span className="grid aspect-[3/4] place-content-center rounded-lg bg-bg text-sm text-muted">PDF 열기</span>
                    )}
                  </a>
                  <span className="num text-xs text-muted">
                    증빙 {r.fiscal_year}-{r.receipt_no}
                  </span>
                  {editable && (mine || isTreasurer(ctx.role)) && (
                    <form action={deleteReceipt}>
                      <input type="hidden" name="transaction_id" value={tx.id} />
                      <input type="hidden" name="receipt_id" value={r.id} />
                      <ConfirmSubmit label="지우기" danger confirm="이 영수증을 지울까요?" />
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {canAddReceipt && <ReceiptAdder ledgerId={tx.ledger_id} transactionId={tx.id} />}
        {!editable && !isTreasurer(ctx.role) && (
          <p className="text-xs text-muted">승인된 청구의 영수증은 바꿀 수 없습니다. 빠진 영수증은 회계담당에게 전달하세요.</p>
        )}
      </section>

      {canEdit && (
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href={`/claims/${tx.id}/edit`} className="underline underline-offset-2">
            청구 수정
          </Link>
          <form action={cancelClaim}>
            <input type="hidden" name="id" value={tx.id} />
            <ConfirmSubmit label="청구 취소" danger confirm="이 청구를 취소할까요? 기록은 남고 목록에서 빠집니다." />
          </form>
        </div>
      )}
    </main>
  );
}
