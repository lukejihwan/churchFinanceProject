"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveClaimantCategories } from "../claimant-actions";

export type TreeCategory = {
  id: string;
  parent_id: string | null;
  name: string;
  depth: number;
  is_active: boolean;
};

type Props = {
  memberId: string;
  categories: TreeCategory[];
  // 지금 저장돼 있는 지정 (항목 id)
  assigned: string[];
};

// 저장 뒤 남을 지정: 체크한 항목 중, 체크한 상위 항목에 포함되는 것은 뺀다.
function effective(checked: Set<string>, parentOf: Map<string, string | null>): Set<string> {
  const result = new Set<string>();
  for (const id of checked) {
    let covered = false;
    let p = parentOf.get(id) ?? null;
    while (p) {
      if (checked.has(p)) {
        covered = true;
        break;
      }
      p = parentOf.get(p) ?? null;
    }
    if (!covered) result.add(id);
  }
  return result;
}

function SaveButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:cursor-default disabled:bg-line disabled:text-muted"
    >
      {pending ? "저장 중…" : "저장"}
    </button>
  );
}

export function ClaimantCategoryForm({ memberId, categories, assigned }: Props) {
  const parentOf = useMemo(() => new Map(categories.map((c) => [c.id, c.parent_id])), [categories]);
  const assignedSet = useMemo(() => new Set(assigned), [assigned]);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(assigned));

  const ancestors = (id: string): string[] => {
    const out: string[] = [];
    let p = parentOf.get(id) ?? null;
    while (p) {
      out.push(p);
      p = parentOf.get(p) ?? null;
    }
    return out;
  };

  // 숨긴 항목은 이미 지정돼 있을 때만 보여 준다(해제할 수 있게).
  const visible = categories.filter((c) => c.is_active || assignedSet.has(c.id));

  const before = effective(assignedSet, parentOf);
  const after = effective(checked, parentOf);
  const added = [...after].filter((id) => !before.has(id));
  const gone = [...before].filter((id) => !after.has(id));
  const merged = gone.filter((id) => ancestors(id).some((a) => after.has(a)));
  const removed = gone.filter((id) => !merged.includes(id));
  const changed = added.length > 0 || gone.length > 0;

  const parts: string[] = [];
  if (added.length > 0) parts.push(`${added.length}개 추가`);
  if (removed.length > 0) parts.push(`${removed.length}개 해제`);
  if (merged.length > 0) parts.push(`상위 항목으로 합치기 ${merged.length}개`);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <form action={saveClaimantCategories} className="grid gap-3 rounded-xl bg-surface p-3">
      <input type="hidden" name="member_id" value={memberId} />
      {[...checked].map((id) => (
        <input key={id} type="hidden" name="category_id" value={id} />
      ))}

      {visible.length === 0 ? (
        <p className="text-sm text-muted">지정할 수 있는 항목이 없습니다. 항목 화면에서 먼저 만드세요.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
          {visible.map((c) => {
            const covering = ancestors(c.id).find((a) => checked.has(a));
            const isChecked = Boolean(covering) || checked.has(c.id);
            return (
              <li key={c.id} className={isChecked ? (covering ? "bg-accent-soft/50" : "bg-accent-soft") : ""}>
                <label
                  className={`flex min-h-12 items-center gap-3 py-2 pr-3 ${covering ? "cursor-default" : "cursor-pointer"}`}
                  style={{ paddingLeft: `${0.75 + (c.depth - 1) * 0.9}rem` }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={Boolean(covering)}
                    onChange={() => toggle(c.id)}
                    className="size-[22px] shrink-0 accent-accent"
                  />
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className={`${c.depth === 1 ? "font-semibold" : ""} ${covering ? "text-muted" : ""}`}>
                      {c.depth > 1 && <span className="mr-1 text-muted">└</span>}
                      {c.name}
                    </span>
                    {covering && <span className="text-xs text-muted">상위 항목에 포함됨</span>}
                    {!c.is_active && (
                      <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">숨김</span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <p aria-live="polite" className={`text-sm ${changed ? "font-semibold text-accent" : "text-muted"}`}>
        {changed ? parts.join(" · ") : "변경된 내용이 없습니다"}
      </p>
      {removed.length > 0 && (
        <p className="text-xs text-muted">해제한 항목에는 새로 청구할 수 없게 됩니다. 지금까지의 청구 기록은 남습니다.</p>
      )}

      <SaveButton disabled={!changed} />
      {changed && (
        <button
          type="button"
          onClick={() => setChecked(new Set(assigned))}
          className="rounded-[10px] border border-line px-4 py-2 text-sm"
        >
          변경 취소
        </button>
      )}
    </form>
  );
}
