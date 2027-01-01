import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";
import { formatDayLabel, formatDateTimeKst, formatWon, categoryLabel, todayIso } from "@/lib/format";
import { CLAIM_STATUS, isPendingClaimStatus, receiptState, type ClaimStatus } from "@/lib/claims";
import { getLedgerBalanceSnapshot } from "@/lib/balances";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ReceiptAdder } from "@/components/receipt-adder";
import { ReceiptGallery } from "@/components/receipt-gallery";
import { ClaimProcessPanel } from "@/components/claim-process-panel";
import { cancelClaim, deleteReceipt } from "../actions";

type Receipt = { id: string };

export default async function ClaimDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string; notice?: string }>;
}) {
  const { id } = await params;
  const { ok, error, notice } = await searchParams;
  const ctx = await getLedgerContext();
  const supabase = await createClient();
  const treasurer = isTreasurer(ctx.role);

  const [{ data: tx }, { data: receiptData }] = await Promise.all([
    supabase
      .from("transactions")
      .select(
        "id, ledger_id, description, amount, memo, occurred_on, posted_on, status, review_note, reviewed_at, no_receipt_reason, created_by, deleted_at, category_id, creator:profiles!transactions_created_by_fkey(name), payee:profiles!transactions_payee_id_fkey(name), reviewer:profiles!transactions_reviewed_by_fkey(name), poster:profiles!transactions_posted_by_fkey(name)",
      )
      .eq("id", id)
      .eq("ledger_id", ctx.ledgerId)
      .maybeSingle(),
    supabase
      .from("receipts")
      .select("id")
      .eq("transaction_id", id)
      .order("receipt_no"),
  ]);
  if (!tx || tx.deleted_at) notFound();

  const status = tx.status as ClaimStatus;
  const isPending = isPendingClaimStatus(status);

  const [{ data: cat }, balanceSnapshot] = await Promise.all([
    tx.category_id
      ? supabase.from("category_paths").select("path").eq("id", tx.category_id).maybeSingle()
      : Promise.resolve({ data: null }),
    treasurer && isPending ? getLedgerBalanceSnapshot(ctx.ledgerId) : Promise.resolve(null),
  ]);

  const receipts = (receiptData ?? []) as Receipt[];
  const receipt = receiptState(receipts.length, tx.no_receipt_reason);
  const editable = status === "pending" || status === "rejected";
  const mine = tx.created_by === ctx.userId;
  const canEdit = editable && (mine || treasurer);
  const canAddReceipt = (editable && mine) || treasurer;
  const canDeleteReceipt = mine || treasurer;

  const creator = (tx.creator as unknown as { name: string } | null)?.name;
  const payee = (tx.payee as unknown as { name: string } | null)?.name;
  const reviewer = (tx.reviewer as unknown as { name: string } | null)?.name;
  const poster = (tx.poster as unknown as { name: string } | null)?.name;
  const catLabel = categoryLabel(cat?.path ?? "");
  const catRemaining =
    balanceSnapshot && tx.category_id
      ? (balanceSnapshot.categoryBalances.get(tx.category_id)?.remaining ?? 0)
      : 0;

  const showSidePanel = treasurer && isPending && balanceSnapshot !== null;

  return (
    <main className="grid gap-5 px-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">청구 상세</h1>
        <Link href="/claims" className="text-sm text-muted underline underline-offset-2">
          청구 목록
        </Link>
      </div>

      {error && (
        <p role="alert" className="rounded-[10px] border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && !error && (
        <p role="status" className="rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          {notice}
        </p>
      )}
      {ok && !error && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          {ok}
        </p>
      )}

      <div className={showSidePanel ? "grid gap-5 md:grid-cols-[minmax(0,1fr)_340px] md:items-start" : "grid gap-5"}>
        <div className="grid gap-5">
          {/* 청구 기본 정보 */}
          <section className="grid gap-3 rounded-xl bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="grid min-w-0 gap-1">
                <span className="text-lg font-semibold">{tx.description}</span>
                <span className="text-sm text-muted">{catLabel}</span>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm ${CLAIM_STATUS[status].className}`}>
                {CLAIM_STATUS[status].label}
              </span>
            </div>
            <strong className="num text-2xl">{formatWon(Number(tx.amount))}</strong>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">사용일</dt>
              <dd>{formatDayLabel(tx.occurred_on)}</dd>
              {status === "completed" && tx.posted_on && (
                <>
                  <dt className="text-muted">이체일</dt>
                  <dd>{formatDayLabel(tx.posted_on)}</dd>
                </>
              )}
              {status === "completed" && (poster || reviewer) && (
                <>
                  <dt className="text-muted">처리자</dt>
                  <dd>
                    {poster || reviewer}
                    {tx.reviewed_at ? ` (${formatDateTimeKst(tx.reviewed_at)})` : ""}
                  </dd>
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

            {/* 반려 안내 */}
            {status === "rejected" && (
              <div className="grid gap-1 rounded-[10px] bg-danger/10 px-3 py-2.5 text-sm text-danger">
                <span className="font-semibold">반려 사유</span>
                <p>{tx.review_note || "반려 사유가 입력되지 않았습니다."}</p>
                {(reviewer || tx.reviewed_at) && (
                  <span className="text-xs opacity-85">
                    반려자: {reviewer ?? "회계담당"}
                    {tx.reviewed_at ? ` · ${formatDateTimeKst(tx.reviewed_at)}` : ""}
                  </span>
                )}
                {mine && (
                  <span className="text-xs opacity-90">
                    고쳐서 다시 저장하면 처리 대기로 돌아갑니다.
                  </span>
                )}
              </div>
            )}

            {/* 완료 안내 + 장부 링크 */}
            {status === "completed" && (
              <div className="grid gap-2 rounded-[10px] bg-accent-soft px-3 py-2.5 text-sm text-accent">
                <div className="font-semibold">이체 완료 · 장부 반영됨</div>
                <p className="text-xs">
                  {tx.posted_on ? `${formatDayLabel(tx.posted_on)} 기준으로 ` : ""}
                  장부와 통장 잔액에 반영되었습니다.
                </p>
                {treasurer && (
                  <div className="flex flex-wrap gap-3 pt-0.5 text-xs font-semibold">
                    <Link href={`/transactions/${tx.id}`} className="underline underline-offset-2">
                      장부에서 거래 보기
                    </Link>
                    {tx.posted_on && (
                      <Link
                        href={`/?m=${tx.posted_on.slice(0, 7)}`}
                        className="underline underline-offset-2"
                      >
                        월별 장부 보기
                      </Link>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 영수증 (완료 후에도 삭제 가능) */}
          <section className="grid gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">영수증 ({receipts.length}장)</h2>
              {canDeleteReceipt && (
                <span className="text-xs text-muted">처리 후에도 삭제 가능</span>
              )}
            </div>
            {receipt.kind === "none" && (
              <p className="rounded-[10px] border border-line bg-surface px-3 py-2 text-sm">
                영수증 없음 · {tx.no_receipt_reason}
              </p>
            )}
            {receipt.kind === "missing_reason" && (
              <p className="rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-sm font-medium text-amber-900 dark:text-amber-200">
                영수증 없음 · 사유 미입력
              </p>
            )}
            <ReceiptGallery
              transactionId={tx.id}
              deleteAction={canDeleteReceipt ? deleteReceipt : undefined}
            />
            {canAddReceipt && <ReceiptAdder ledgerId={tx.ledger_id} transactionId={tx.id} />}
            {!editable && !treasurer && (
              <p className="text-xs text-muted">
                추가 영수증이 필요하면 회계담당에게 전달하세요. 기존 영수증은 필요 시 삭제할 수 있습니다.
              </p>
            )}
          </section>

          {canEdit && (
            <div className="flex flex-wrap gap-4 text-sm">
              <Link href={`/claims/${tx.id}/edit`} className="underline underline-offset-2">
                청구 수정
              </Link>
              <form action={cancelClaim}>
                <input type="hidden" name="id" value={tx.id} />
                <ConfirmSubmit
                  label="청구 취소"
                  danger
                  confirm="이 청구를 취소할까요? 기록은 남고 목록에서 빠집니다."
                />
              </form>
            </div>
          )}
        </div>

        {/* 회계담당 처리 패널 (PC에서는 오른쪽 고정, 모바일에서는 아래) */}
        {showSidePanel && (
          <div className="md:sticky md:top-28">
            <ClaimProcessPanel
              claimId={tx.id}
              fiscalYear={balanceSnapshot.fiscalYear}
              amount={Number(tx.amount)}
              categoryLabel={catLabel}
              categoryRemaining={catRemaining}
              bankBalance={balanceSnapshot.bankBalance}
              today={todayIso()}
            />
          </div>
        )}
      </div>
    </main>
  );
}
