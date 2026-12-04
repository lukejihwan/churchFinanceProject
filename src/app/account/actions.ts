"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { toAuthPassword } from "@/lib/auth";
import { MIN_PASSWORD_LENGTH, nameErrorMessage, validateName } from "@/lib/names";

export type AccountState = { error?: string; ok?: string };

async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

export async function changeMyName(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const { supabase, user } = await currentUser();
  const name = String(formData.get("name") ?? "").trim();
  const invalid = validateName(name);
  if (invalid) return { error: invalid };

  const { error } = await supabase.from("profiles").update({ name }).eq("id", user.id);
  if (error) return { error: nameErrorMessage(error.message) };
  revalidatePath("/", "layout");
  return { ok: `이름을 '${name}'(으)로 바꿨습니다. 다음 로그인부터 이 이름을 입력하세요.` };
}

export async function changeMyPassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const { supabase, user } = await currentUser();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!current || !next) return { error: "현재 비밀번호와 새 비밀번호를 입력하세요." };
  if (next.length < MIN_PASSWORD_LENGTH) return { error: `새 비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상으로 정하세요.` };
  if (next !== confirm) return { error: "새 비밀번호 확인이 일치하지 않습니다." };
  if (next === current) return { error: "지금과 다른 비밀번호를 정하세요." };

  // 현재 비밀번호 확인
  const { error: checkError } = await supabase.auth.signInWithPassword({
    email: user.email!,
    password: toAuthPassword(current),
  });
  if (checkError) return { error: "현재 비밀번호가 맞지 않습니다." };

  const { error } = await supabase.auth.updateUser({ password: toAuthPassword(next) });
  if (error) return { error: `비밀번호를 바꾸지 못했습니다: ${error.message}` };
  return { ok: "비밀번호를 바꿨습니다." };
}
