"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";

// 결과는 주소의 ?error= / ?ok= 로 돌려준다(화면 상단에 표시).
function done(params: { error?: string; ok?: string }): never {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  redirect(`/categories?${q}`);
}

async function requireTreasurer() {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/");
  return ctx;
}

function readName(formData: FormData): string | null {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return null;
  return name;
}

function friendly(message: string): string {
  if (message.includes("duplicate key") || message.includes("unique")) {
    return "같은 위치에 같은 이름의 항목이 이미 있습니다.";
  }
  if (message.includes("violates foreign key")) {
    return "거래나 하위 항목이 있는 항목은 삭제할 수 없습니다. 대신 숨기세요.";
  }
  if (message.includes("categories_name_check")) {
    return "항목 이름에는 '/'를 쓸 수 없습니다.";
  }
  return message;
}

export async function addCategory(formData: FormData) {
  const ctx = await requireTreasurer();
  const name = readName(formData);
  if (!name) done({ error: "항목 이름을 입력하세요." });
  const parentId = String(formData.get("parent_id") ?? "") || null;

  const supabase = await createClient();
  const { error } = await supabase
    .from("categories")
    .insert({ ledger_id: ctx.ledgerId, parent_id: parentId, name });
  if (error) done({ error: friendly(error.message) });
  revalidatePath("/categories");
  done({ ok: `'${name}' 항목을 추가했습니다.` });
}

export async function renameCategory(formData: FormData) {
  await requireTreasurer();
  const id = String(formData.get("id"));
  const name = readName(formData);
  if (!name) done({ error: "항목 이름을 입력하세요." });

  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ name }).eq("id", id);
  if (error) done({ error: friendly(error.message) });
  revalidatePath("/categories");
  revalidatePath("/");
  done({ ok: `이름을 '${name}'(으)로 바꿨습니다.` });
}

export async function setCategoryActive(formData: FormData) {
  await requireTreasurer();
  const id = String(formData.get("id"));
  const active = formData.get("active") === "1";

  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ is_active: active }).eq("id", id);
  if (error) done({ error: friendly(error.message) });
  revalidatePath("/categories");
  done({ ok: active ? "항목을 다시 사용합니다." : "항목을 숨겼습니다. 거래 입력 목록에 나오지 않습니다." });
}

export async function deleteCategory(formData: FormData) {
  await requireTreasurer();
  const id = String(formData.get("id"));

  const supabase = await createClient();
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) done({ error: friendly(error.message) });
  revalidatePath("/categories");
  done({ ok: "항목을 삭제했습니다." });
}
