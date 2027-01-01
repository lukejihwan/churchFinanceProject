import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, ROLE_LABELS, type Role, requireTreasurerPage } from "@/lib/ledger";
import { ClaimantCategoryForm } from "./claimant-category-form";

type ClaimantRow = { category_id: string };

export default async function MemberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ memberId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { memberId } = await params;
  const { error, ok } = await searchParams;
  const ctx = await requireTreasurerPage();
  const supabase = await createClient();

  const { data: member } = await supabase
    .from("ledger_members")
    .select("id, user_id, role, profiles(name)")
    .eq("id", memberId)
    .eq("ledger_id", ctx.ledgerId)
    .maybeSingle();
  if (!member) notFound();
  const name = (member.profiles as unknown as { name: string } | null)?.name ?? "(이름 없음)";

  const [{ data: claimantData }, categories] = await Promise.all([
    supabase
      .from("category_claimants")
      .select("category_id")
      .eq("ledger_id", ctx.ledgerId)
      .eq("user_id", member.user_id),
    getCategoryPaths(ctx.ledgerId),
  ]);
  const assigned = ((claimantData ?? []) as ClaimantRow[]).map((c) => c.category_id);

  return (
    <main className="grid gap-5 px-4 pt-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-lg font-bold">
          {name}
          <span className="ml-2 rounded-full border border-line px-2 py-0.5 align-middle text-xs font-normal text-muted">
            {ROLE_LABELS[member.role as Role]}
          </span>
        </h1>
        <Link href="/members" className="shrink-0 text-sm text-muted underline underline-offset-2">
          구성원 목록
        </Link>
      </div>

      {member.role === "treasurer" && (
        <p className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          회계담당은 부서 장부 전체를 보고 모든 항목에 입력할 수 있어서 청구 항목을 따로 지정하지 않아도 됩니다.
        </p>
      )}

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

      {member.role === "member" && (
        <section className="grid gap-2">
          <h2 className="font-semibold">청구 항목</h2>
          <p className="text-sm text-muted">
            체크한 항목과 그 하위 항목에 지출을 청구할 수 있습니다. 여러 개를 체크한 뒤 저장을 한 번 누르면 됩니다.
            이 구성원은 본인이 올린 청구와 해당 항목의 남은 예산을 볼 수 있어요.
          </p>
          <ClaimantCategoryForm
            key={assigned.slice().sort().join(",")}
            memberId={member.id}
            categories={categories.map((c) => ({
              id: c.id,
              parent_id: c.parent_id,
              name: c.name,
              depth: c.depth,
              is_active: c.is_active,
            }))}
            assigned={assigned}
          />
        </section>
      )}
    </main>
  );
}
