import { createClient } from "@/lib/supabase/server";
import { ConfirmSubmit } from "@/components/confirm-submit";

type Receipt = {
  id: string;
  receipt_no: number;
  fiscal_year: number;
  storage_path: string;
  content_type: string | null;
};

// 거래(청구)에 붙은 영수증 목록. 비공개 저장소라 1시간짜리 임시 주소로 보여준다.
// deleteAction 이 있으면 지우기 버튼을 보여준다(승인 전에만 넘긴다).
export async function ReceiptGallery({
  transactionId,
  deleteAction,
}: {
  transactionId: string;
  deleteAction?: (formData: FormData) => Promise<void>;
}) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("receipts")
    .select("id, receipt_no, fiscal_year, storage_path, content_type")
    .eq("transaction_id", transactionId)
    .order("receipt_no");
  const receipts = (data ?? []) as Receipt[];
  if (receipts.length === 0) return null;

  const { data: signed } = await supabase.storage
    .from("receipts")
    .createSignedUrls(receipts.map((r) => r.storage_path), 60 * 60);
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  return (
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
            {deleteAction && (
              <form action={deleteAction}>
                <input type="hidden" name="transaction_id" value={transactionId} />
                <input type="hidden" name="receipt_id" value={r.id} />
                <ConfirmSubmit label="지우기" danger confirm="이 영수증을 지울까요?" />
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}
