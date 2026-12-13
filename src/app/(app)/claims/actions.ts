"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaimableCategories, getLedgerContext } from "@/lib/ledger";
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
  const parsed = await parseClaim(formData, count ?? 0);
  if (typeof parsed === "string") return { error: parsed };

  const { data, error } = await supabase.from("transactions").update(parsed).eq("id", id).select("id");
  if (error) return { error: `저장하지 못했습니다: ${error.message}` };
  if (!data?.length) return { error: "이 청구를 고칠 수 없습니다." };
  revalidatePath("/claims");
  redirect(`/claims/${id}?ok=${encodeURIComponent("청구를 수정했습니다.")}`);
}

function back(id: string, params: { error?: string; ok?: string }): never {
  redirect(`/claims/${id}?${new URLSearchParams(params as Record<string, string>).toString()}`);
}

// 승인 전 청구 취소: 삭제 표시만 하고 기록은 남긴다.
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
  if (!data?.length) back(id, { error: "이미 승인된 청구는 취소할 수 없습니다." });
  revalidatePath("/claims");
  redirect(`/claims?ok=${encodeURIComponent("청구를 취소했습니다.")}`);
}

// 영수증 삭제 (승인 전에만. 권한은 DB·저장소 규칙이 다시 확인한다)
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
  if (!data?.length) back(id, { error: "승인된 청구의 영수증은 지울 수 없습니다." });
  await supabase.storage.from("receipts").remove(data.map((r) => r.storage_path));
  revalidatePath(`/claims/${id}`);
  back(id, { ok: "영수증을 지웠습니다." });
}
