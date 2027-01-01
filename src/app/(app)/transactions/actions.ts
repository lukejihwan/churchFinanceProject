"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getKinds, getLedgerContext, isTreasurer } from "@/lib/ledger";

export type TxFormState = { error?: string; created?: { id: string; ledgerId: string; next: string } };

type Parsed = {
  kind: string;
  direction: "in" | "out";
  category_id: string | null;
  amount: number;
  description: string;
  memo: string | null;
  occurred_on: string;
};

async function parse(formData: FormData): Promise<Parsed | string> {
  const kinds = await getKinds();
  const kind = kinds.find((k) => k.code === formData.get("kind"));
  if (!kind) return "거래 유형을 고르세요.";

  const direction =
    kind.direction_rule === "both" ? String(formData.get("direction")) : kind.direction_rule;
  if (direction !== "in" && direction !== "out") return "들어온 돈인지 나간 돈인지 고르세요.";

  const categoryId = String(formData.get("category_id") ?? "");
  if (kind.requires_category && !categoryId) return "항목을 고르세요.";

  const amount = Number(String(formData.get("amount") ?? "").replace(/[^\d]/g, ""));
  if (!Number.isSafeInteger(amount) || amount <= 0) return "금액을 1원 이상으로 입력하세요.";

  const description = String(formData.get("description") ?? "").trim();
  if (!description) return "내용을 입력하세요.";

  const occurredOn = String(formData.get("occurred_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occurredOn)) return "날짜를 입력하세요.";

  const memo = String(formData.get("memo") ?? "").trim();
  return {
    kind: kind.code,
    direction,
    category_id: kind.requires_category ? categoryId : null,
    amount,
    description,
    memo: memo || null,
    occurred_on: occurredOn,
  };
}

async function requireTreasurer() {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/");
  return ctx;
}

// 1차: 회계 담당이 직접 입력하는 거래는 바로 장부에 반영(완료)한다. 반영일 = 거래일.
export async function createTransaction(_prev: TxFormState, formData: FormData): Promise<TxFormState> {
  const ctx = await requireTreasurer();
  const parsed = await parse(formData);
  if (typeof parsed === "string") return { error: parsed };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .insert({
      ...parsed,
      ledger_id: ctx.ledgerId,
      status: "completed",
      posted_on: parsed.occurred_on,
    })
    .select("id")
    .single();
  if (error) return { error: `저장하지 못했습니다: ${error.message}` };

  revalidatePath("/");
  // 영수증은 브라우저가 저장소로 직접 올린 뒤 next 로 이동한다
  const again = formData.get("again") === "1";
  return {
    created: {
      id: data.id,
      ledgerId: ctx.ledgerId,
      next: again ? "/transactions/new?saved=1" : `/?m=${parsed.occurred_on.slice(0, 7)}`,
    },
  };
}

export async function updateTransaction(
  id: string,
  _prev: TxFormState,
  formData: FormData,
): Promise<TxFormState> {
  await requireTreasurer();
  const parsed = await parse(formData);
  if (typeof parsed === "string") return { error: parsed };

  const supabase = await createClient();
  const { error } = await supabase
    .from("transactions")
    .update({ ...parsed, posted_on: parsed.occurred_on })
    .eq("id", id);
  if (error) return { error: `저장하지 못했습니다: ${error.message}` };

  revalidatePath("/");
  redirect(`/?m=${parsed.occurred_on.slice(0, 7)}`);
}

// 실제로 지우지 않고 삭제 표시만 한다(변경 이력에 남음).
// 실패하면 이유를 돌려준다(예: 입금 기록을 지우면 통장 잔액이 마이너스가 되는 경우).
export async function deleteTransaction(id: string, month: string): Promise<string | undefined> {
  await requireTreasurer();
  const supabase = await createClient();
  const { error } = await supabase
    .from("transactions")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return `삭제하지 못했습니다: ${error.message}`;
  revalidatePath("/");
  redirect(`/?m=${month}`);
}

// 장부 거래 상세에서도 영수증을 삭제할 수 있다(완료 후에도 삭제 허용).
export async function deleteTransactionReceipt(formData: FormData) {
  await requireTreasurer();
  const id = String(formData.get("transaction_id") ?? "");
  const receiptId = String(formData.get("receipt_id") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receipts")
    .delete()
    .eq("id", receiptId)
    .select("storage_path");
  if (error) redirect(`/transactions/${id}?error=${encodeURIComponent(error.message)}`);
  if (!data?.length) redirect(`/transactions/${id}?error=${encodeURIComponent("영수증을 지울 수 없습니다.")}`);
  const { error: storageError } = await supabase.storage
    .from("receipts")
    .remove(data.map((r) => r.storage_path));
  revalidatePath(`/transactions/${id}`);
  revalidatePath(`/claims/${id}`);
  if (storageError) {
    console.error("영수증 파일 삭제 실패", { transactionId: id, receiptId, message: storageError.message });
    redirect(
      `/transactions/${id}?notice=${encodeURIComponent("영수증은 지웠지만 저장된 영수증 파일은 지우지 못했습니다.")}`,
    );
  }
  redirect(`/transactions/${id}`);
}
