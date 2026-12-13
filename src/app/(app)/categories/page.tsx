import { getCategoryPaths, requireTreasurerPage } from "@/lib/ledger";
import { addCategory, deleteCategory, renameCategory, setCategoryActive } from "./actions";

export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { error, ok } = await searchParams;
  const ctx = await requireTreasurerPage();
  const categories = await getCategoryPaths(ctx.ledgerId);
  const hasChildren = new Set(categories.map((c) => c.parent_id).filter(Boolean));

  return (
    <main className="grid gap-5 px-4 pt-4">
      <div className="grid gap-1">
        <h1 className="text-lg font-bold">항목</h1>
        <p className="text-sm text-muted">
          상위 항목의 합계에는 하위 항목이 모두 포함됩니다. 거래가 있는 항목은 삭제 대신 숨기세요.
        </p>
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

      {categories.length === 0 ? (
        <p className="text-muted">아직 항목이 없습니다. 아래에서 맨 위 항목(예: 부서 이름)부터 추가하세요.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
          {categories.map((c) => (
            <li key={c.id}>
              <details className="group">
                <summary
                  className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 pr-3"
                  style={{ paddingLeft: `${0.75 + (c.depth - 1) * 1.1}rem` }}
                >
                  <span className={`min-w-0 truncate ${c.depth === 1 ? "font-semibold" : ""} ${c.is_active ? "" : "text-muted line-through"}`}>
                    {c.depth > 1 && <span className="mr-1 text-muted">└</span>}
                    {c.name}
                  </span>
                  <span className="shrink-0 text-xs text-muted group-open:hidden">편집</span>
                  <span className="hidden shrink-0 text-xs text-muted group-open:inline">닫기</span>
                </summary>

                <div className="grid gap-3 border-t border-line bg-bg/60 px-3 py-3">
                  <form action={renameCategory} className="flex gap-2">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" id={`rename-${c.id}`} aria-label="새 이름" className="field" defaultValue={c.name} required />
                    <button type="submit" className="shrink-0 rounded-[10px] border border-line bg-surface px-3">
                      이름 변경
                    </button>
                  </form>

                  <form action={addCategory} className="flex gap-2">
                    <input type="hidden" name="parent_id" value={c.id} />
                    <input name="name" id={`child-${c.id}`} aria-label="하위 항목 이름" className="field" placeholder={`'${c.name}' 아래에 추가`} required />
                    <button type="submit" className="shrink-0 rounded-[10px] bg-accent px-3 font-semibold text-accent-fg">
                      추가
                    </button>
                  </form>

                  <div className="flex flex-wrap gap-4 text-sm">
                    <form action={setCategoryActive}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="active" value={c.is_active ? "0" : "1"} />
                      <button type="submit" className="underline underline-offset-2">
                        {c.is_active ? "숨기기" : "다시 사용"}
                      </button>
                    </form>
                    {!hasChildren.has(c.id) && (
                      <form action={deleteCategory}>
                        <input type="hidden" name="id" value={c.id} />
                        <button type="submit" className="text-danger underline underline-offset-2">
                          삭제 (거래가 없을 때만)
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}

      <form action={addCategory} className="grid gap-2 rounded-xl bg-surface p-3">
        <label htmlFor="top-name" className="text-sm text-muted">
          맨 위 항목 추가
        </label>
        <div className="flex gap-2">
          <input id="top-name" name="name" className="field" placeholder="예: 시심나" required />
          <button type="submit" className="shrink-0 rounded-[10px] bg-accent px-4 font-semibold text-accent-fg">
            추가
          </button>
        </div>
      </form>
    </main>
  );
}
