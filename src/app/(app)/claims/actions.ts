"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaimableCategories, getLedgerContext, isTreasurer } from "@/lib/ledger";
import { todayIso } from "@/lib/format";

export type ClaimFormState = { error?: string; created?: { id: string; ledgerId: string } };

type ParsedClaim = {
  category_id: string;
  occurred_on: string;
  description: string;
  amount: number;
  memo: string | null;
  no_receipt_reason: string | null;
};

// receiptCount: 함께 올릴 영수증 수(새 청구) 또는 이미 붙은 영수증 수(수정)
async function parseClaim(formData: FormData, receiptCount: number): Promise<ParsedClaim | string> {
  const ctx = await getLedgerContext();
  const categoryId = String(formData.get("category_id") ?? "");
  const claimable = await getClaimableCategories(ctx);
  if (!claimable.some((c) => c.id === categoryId)) return "청구할 항목을 고르세요.";

  const occurredOn = String(formData.get("occurred_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occurredOn)) return "사용일을 입력하세요.";
  if (occurredOn > todayIso()) return "사용일은 오늘 이후로 정할 수 없습니다.";

  const description = String(formData.get("description") ?? "").trim();
  if (!description) return "내용을 입력하세요.";

  const amount = Number(String(formData.get("amount") ?? "").replace(/[^\d]/g, ""));
  if (!Number.isSafeInteger(amount) || amount <= 0) return "금액을 1원 이상으로 입력하세요.";

  const noReceipt = formData.get("no_receipt") === "1";
  const reason = String(formData.get("no_receipt_reason") ?? "").trim();
  if (noReceipt && !reason) return "영수증이 없는 이유를 적어 주세요.";
  if (!noReceipt && receiptCount === 0) return "영수증 사진이나 파일을 첨부하세요. 없다면 '영수증이 없어요'를 고르고 이유를 적어 주세요.";

  const memo = String(formData.get("memo") ?? "").trim();
  return {
    category_id: categoryId,
    occurred_on: occurredOn,
    description,
    amount,
    memo: memo || null,
    no_receipt_reason: noReceipt ? reason : null,
  };
}

// 청구 저장. 영수증 파일은 이후 브라우저가 저장소로 직접 올린다(요청 크기 제한 때문).
export async function createClaim(_prev: ClaimFormState, formData: FormData): Promise<ClaimFormState> {
  const ctx = await getLedgerContext();
  const receiptCount = Number(formData.get("receipt_count") ?? 0);
  const parsed = await parseClaim(formData, receiptCount);
  if (typeof parsed === "string") return { error: parsed };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .insert({
      ...parsed,
      ledger_id: ctx.ledgerId,
      kind: "expense",
      direction: "out",
      status: "pending",
      is_claim: true,
    })
    .select("id")
    .single();
  if (error) return { error: `청구하지 못했습니다: ${error.message}` };

  revalidatePath("/claims");
  return { created: { id: data.id, ledgerId: ctx.ledgerId } };
}

export async function updateClaim(id: string, _prev: ClaimFormState, formData: FormData): Promise<ClaimFormState> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("receipts")
    .select("id", { count: "exact", head: true })
    .eq("transaction_id", id);
  // 영수증이 있으면 수정 화면에서 '영수증이 없어요'를 쓰지 않는다.
  if ((count ?? 0) > 0) formData.delete("no_receipt");
  const parsed = await parseClaim(formData, count ?? 0);
  if (typeof parsed === "string") return { error: parsed };

  // 영수증이 있는 청구를 수정할 때는 처음 기록한 '영수증 없음' 사유를 그대로 둔다.
  const { no_receipt_reason, ...rest } = parsed;
  const changes = (count ?? 0) > 0 ? rest : { ...rest, no_receipt_reason };
  const { data, error } = await supabase.from("transactions").update(changes).eq("id", id).select("id");
  if (error) return { error: `저장하지 못했습니다: ${error.message}` };
  if (!data?.length) return { error: "이 청구를 고칠 수 없습니다." };
  revalidatePath("/claims");
  revalidatePath(`/claims/${id}`);
  redirect(`/claims/${id}?ok=${encodeURIComponent("청구를 수정했습니다.")}`);
}

function back(id: string, params: { error?: string; ok?: string; notice?: string }): never {
  redirect(`/claims/${id}?${new URLSearchParams(params as Record<string, string>).toString()}`);
}

// 회계담당: 1단계 이체 완료 처리 (처리 대기 → 완료).
// 항목 예산이 초과돼도 통장 전체 잔액이 충분하면 허용되며, 잔액 부족은 DB 트리거가 한 번 더 막는다.
export async function completeClaim(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const postedOn = String(formData.get("posted_on") ?? "").trim();
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) back(id, { error: "회계담당만 이체 완료 처리할 수 있습니다." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(postedOn)) back(id, { error: "이체일(통장 반영일)을 입력하세요." });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({
      status: "completed",
      posted_on: postedOn,
      review_note: null,
    })
    .eq("id", id)
    .eq("ledger_id", ctx.ledgerId)
    .in("status", ["pending", "approved"])
    .is("deleted_at", null)
    .select("id");

  if (error) back(id, { error: error.message });
  if (!data?.length) back(id, { error: "이미 처리되었거나 찾을 수 없는 청구입니다." });

  revalidatePath("/claims");
  revalidatePath(`/claims/${id}`);
  revalidatePath("/");
  back(id, { ok: `이체 완료(${postedOn}) 처리했습니다. 장부와 통장 잔액에 반영되었습니다.` });
}

// 회계담당: 청구 반려 (처리 대기 → 반려). 반려 사유 필수.
export async function rejectClaim(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const reviewNote = String(formData.get("review_note") ?? "").trim();
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) back(id, { error: "회계담당만 반려할 수 있습니다." });
  if (!reviewNote) back(id, { error: "반려 사유를 입력해 주세요." });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({
      status: "rejected",
      review_note: reviewNote,
    })
    .eq("id", id)
    .eq("ledger_id", ctx.ledgerId)
    .in("status", ["pending", "approved"])
    .is("deleted_at", null)
    .select("id");

  if (error) back(id, { error: error.message });
  if (!data?.length) back(id, { error: "이미 처리되었거나 찾을 수 없는 청구입니다." });

  revalidatePath("/claims");
  revalidatePath(`/claims/${id}`);
  back(id, { ok: "청구를 반려했습니다. 청구자가 수정해 다시 저장하면 처리 대기로 돌아옵니다." });
}

// 처리 전 청구 취소: 삭제 표시만 하고 기록은 남긴다.
export async function cancelClaim(formData: FormData) {
  const id = String(formData.get("id"));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["pending", "rejected"])
    .select("id");
  if (error) back(id, { error: error.message });
  if (!data?.length) back(id, { error: "이미 완료된 청구는 취소할 수 없습니다." });
  revalidatePath("/claims");
  redirect(`/claims?ok=${encodeURIComponent("청구를 취소했습니다.")}`);
}

// 영수증 삭제 (완료 후에도 청구자 본인 또는 회계담당이 삭제 가능. 권한은 DB·저장소 규칙이 확인)
export async function deleteReceipt(formData: FormData) {
  const id = String(formData.get("transaction_id"));
  const receiptId = String(formData.get("receipt_id"));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receipts")
    .delete()
    .eq("id", receiptId)
    .select("storage_path");
  if (error) back(id, { error: error.message });
  if (!data?.length) back(id, { error: "영수증을 지울 수 없습니다." });
  const { error: storageError } = await supabase.storage
    .from("receipts")
    .remove(data.map((r) => r.storage_path));
  revalidatePath(`/claims/${id}`);
  revalidatePath(`/transactions/${id}`);
  if (storageError) {
    // 영수증 기록은 이미 지워졌으므로 삭제를 되돌리지 않고, 파일만 남았다는 사실을 알린다.
    console.error("영수증 파일 삭제 실패", { transactionId: id, receiptId, message: storageError.message });
    back(id, {
      ok: "영수증을 지웠습니다.",
      notice: "다만 저장된 영수증 파일은 지우지 못했습니다. 화면과 목록에서는 빠진 상태입니다.",
    });
  }
  back(id, { ok: "영수증을 지웠습니다." });
}
