import Link from "next/link";
import { categoryLabel } from "@/lib/format";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, ROLE_LABELS, type Role, requireTreasurerPage } from "@/lib/ledger";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { addClaimant, changeClaimantScope, removeClaimant } from "../claimant-actions";

const SCOPES = [
  { value: "own", label: "본인 청구만", hint: "이 항목에 자기가 올린 청구만 봅니다" },
  { value: "category", label: "항목 전체 거래", hint: "예산, 다른 사람 청구를 포함한 이 항목의 모든 거래를 봅니다" },
] as const;

type ClaimantRow = { id: string; category_id: string; view_scope: "own" | "category" };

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
      .select("id, category_id, view_scope")
      .eq("ledger_id", ctx.ledgerId)
      .eq("user_id", member.user_id),
    getCategoryPaths(ctx.ledgerId),
  ]);
  const pathOf = new Map(categories.map((c) => [c.id, c.path]));
  const order = new Map(categories.map((c, i) => [c.id, i]));
  const claimants = ((claimantData ?? []) as ClaimantRow[]).sort(
    (a, b) => (order.get(a.category_id) ?? 0) - (order.get(b.category_id) ?? 0),
  );
  const assigned = new Set(claimants.map((c) => c.category_id));
  const options = categories.filter((c) => c.is_active && !assigned.has(c.id));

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

      <section className="grid gap-2">
        <h2 className="font-semibold">청구 항목</h2>
        <p className="text-sm text-muted">
          지정한 항목과 그 하위 항목에 지출을 청구할 수 있습니다. 조회 범위와 상관없이 그 항목의 남은 예산은 볼 수 있어요.
        </p>
        {claimants.length === 0 ? (
          <p className="rounded-xl bg-surface px-3 py-4 text-muted">아직 지정된 항목이 없습니다. 아래에서 추가하세요.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
            {claimants.map((c) => (
              <li key={c.id} className="grid gap-2 px-3 py-3">
                <span className="font-medium">{categoryLabel(pathOf.get(c.category_id) ?? "")}</span>
                <form action={changeClaimantScope} className="flex flex-wrap gap-2">
                  <input type="hidden" name="member_id" value={member.id} />
                  <input type="hidden" name="claimant_id" value={c.id} />
                  {SCOPES.map((s) => (
                    <button
                      key={s.value}
                      type="submit"
                      name="view_scope"
                      value={s.value}
                      aria-pressed={c.view_scope === s.value}
                      disabled={c.view_scope === s.value}
                      className="rounded-full border border-line px-3 py-1 text-sm aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent"
                    >
                      {s.label}
                    </button>
                  ))}
                </form>
                <form action={removeClaimant}>
                  <input type="hidden" name="member_id" value={member.id} />
                  <input type="hidden" name="claimant_id" value={c.id} />
                  <ConfirmSubmit
                    label="지정 해제"
                    danger
                    confirm="이 항목 지정을 해제할까요? 더 이상 이 항목에 청구할 수 없고, 지금까지의 청구 기록은 남습니다."
                  />
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form action={addClaimant} className="grid gap-3 rounded-xl bg-surface p-3">
        <h2 className="font-semibold">청구 항목 추가</h2>
        <input type="hidden" name="member_id" value={member.id} />
        <input type="hidden" name="user_id" value={member.user_id} />
        {options.length === 0 ? (
          <p className="text-sm text-muted">
            추가할 수 있는 항목이 없습니다. <Link href="/categories" className="text-accent underline underline-offset-2">항목</Link>
            에서 먼저 만드세요.
          </p>
        ) : (
          <>
            <label className="grid gap-1.5">
              <span className="text-sm text-muted">항목</span>
              <select id="claim-category" name="category_id" className="field" defaultValue="" required>
                <option value="" disabled>
                  항목 선택
                </option>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryLabel(c.path)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-sm text-muted">조회 범위</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {SCOPES.map((s) => (
                  <label key={s.value} className="cursor-pointer">
                    <input
                      type="radio"
                      name="view_scope"
                      value={s.value}
                      defaultChecked={s.value === "own"}
                      className="peer sr-only"
                    />
                    <span className="grid rounded-[10px] border border-line bg-surface px-3 py-2 peer-checked:border-accent peer-checked:bg-accent-soft peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                      <span className="font-semibold">{s.label}</span>
                      <span className="text-xs text-muted">{s.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg">
              항목 지정
            </button>
          </>
        )}
      </form>
    </main>
  );
}
