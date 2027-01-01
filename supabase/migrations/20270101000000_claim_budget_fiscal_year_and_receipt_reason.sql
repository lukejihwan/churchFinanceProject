-- =====================================================================
-- 청구 항목 남은 예산을 현재 회계연도 기준으로 계산 + 영수증을 추가하면 '영수증 없음' 사유 지우기
--
-- 1) 항목별 남은 예산 (이월 없음)
--   - 지금까지는 전체 기간을 합쳐서 계산했다. 이제 그 장부의 "현재 회계연도"
--     (한국 시간 오늘 기준)에 속하는 거래만 센다. 지난 회계연도 잔액은 이월하지 않는다.
--   - 날짜 기준은 장부 연도별 보기·엑셀 내보내기와 같게 맞춘다.
--       완료된 거래        : 이체일(posted_on)
--       처리 대기 중인 청구 : 아직 이체일이 없으므로 사용일(occurred_on)
--   - 함수 이름·인자·돌려주는 칸은 그대로 둔다 (create or replace).
--
-- 2) 영수증 추가 시 no_receipt_reason 비우기
--   - '영수증 없음' 사유를 적어 올린 청구에 나중에 영수증이 붙으면 사유를 자동으로 지운다.
--   - 입력자(member)가 올려도 동작하도록 security definer 로 만들고, 지우는 칸은
--     no_receipt_reason 하나뿐이다. 변경 이력(audit_log)은 기존 거래 이력 트리거가 남긴다.
--   - 이미 영수증이 있는데 사유가 남아 있는 기존 청구도 한 번 정리한다.
-- =====================================================================

create or replace function public.my_claim_categories(p_ledger_id uuid)
returns table (
  category_id uuid, path text, view_scope public.claim_view_scope,
  received bigint, spent bigint, in_review bigint, remaining bigint
)
language sql stable security definer set search_path = ''
as $$
  with recursive
  fy as (
    select r.start_date, r.end_date
    from public.ledgers l
    cross join lateral public.fiscal_year_range(
      l.id,
      public.fiscal_year_of(l.fiscal_year_start_month, (now() at time zone 'Asia/Seoul')::date)
    ) r
    where l.id = p_ledger_id
  ),
  mine as (
    select cc.category_id, cc.view_scope
    from public.category_claimants cc
    join public.ledger_members m on m.ledger_id = cc.ledger_id and m.user_id = cc.user_id
    where cc.ledger_id = p_ledger_id and cc.user_id = auth.uid()
  ),
  subtree as (
    select mine.category_id as root_id, mine.category_id as id from mine
    union all
    select s.root_id, c.id from subtree s join public.categories c on c.parent_id = s.id
  ),
  paths as (
    select c.id, c.parent_id, c.name::text as path from public.categories c
    where c.ledger_id = p_ledger_id and c.parent_id is null
    union all
    select c.id, c.parent_id, p.path || '/' || c.name
    from public.categories c join paths p on c.parent_id = p.id
  )
  select
    mine.category_id, paths.path, mine.view_scope,
    coalesce(sum(t.amount) filter (where t.status = 'completed' and t.direction = 'in'), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.status = 'completed' and t.direction = 'out'), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.status in ('pending', 'approved') and t.direction = 'out'), 0)::bigint,
    coalesce(sum(case when t.direction = 'in' then t.amount else -t.amount end)
             filter (where t.status = 'completed'), 0)::bigint
  from mine
  join paths on paths.id = mine.category_id
  join subtree s on s.root_id = mine.category_id
  left join public.transactions t
         on t.category_id = s.id
        and t.deleted_at is null
        and exists (select 1 from public.transaction_kinds k
                    where k.code = t.kind and k.counts_in_report)
        and (case when t.status = 'completed' then t.posted_on else t.occurred_on end)
            between (select start_date from fy) and (select end_date from fy)
  group by mine.category_id, paths.path, mine.view_scope
  order by paths.path;
$$;

-- ---------------------------------------------------------------------
-- 영수증이 추가되면 그 거래의 '영수증 없음' 사유를 지운다
-- ---------------------------------------------------------------------
create function public.receipts_clear_no_receipt_reason()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.transactions
    where id = new.transaction_id and no_receipt_reason is not null
  ) then
    return null;
  end if;

  -- 거래 수정 트리거(transactions_guard)는 입력자가 고치면 상태를 다시 '처리 대기'로 돌린다.
  -- 영수증을 추가한 것만으로 반려된 청구가 처리 대기로 바뀌면 안 되므로,
  -- 이 자동 정리 중에는 아래 트리거가 상태·검토 기록을 원래대로 되돌리게 표시해 둔다.
  perform set_config('app.clearing_no_receipt_reason', '1', true);
  update public.transactions
     set no_receipt_reason = null
   where id = new.transaction_id
     and no_receipt_reason is not null;
  perform set_config('app.clearing_no_receipt_reason', '', true);
  return null;
end;
$$;

create trigger receipts_clear_no_receipt_reason
  after insert on public.receipts
  for each row execute function public.receipts_clear_no_receipt_reason();

-- 위 자동 정리로 생긴 거래 수정에서는 사유 말고 다른 값이 바뀌지 않게 한다.
-- 이름 순서상 transactions_guard, transactions_payee_and_date 다음에 실행된다.
create function public.transactions_keep_state_on_reason_clear()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('app.clearing_no_receipt_reason', true), '') = '1' then
    new.status := old.status;
    new.posted_on := old.posted_on;
    new.posted_by := old.posted_by;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    new.review_note := old.review_note;
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
    new.payee_id := old.payee_id;
    new.is_claim := old.is_claim;
  end if;
  return new;
end;
$$;

create trigger transactions_keep_state_on_reason_clear
  before update on public.transactions
  for each row execute function public.transactions_keep_state_on_reason_clear();

revoke execute on function public.receipts_clear_no_receipt_reason() from public, anon, authenticated;
revoke execute on function public.transactions_keep_state_on_reason_clear() from public, anon, authenticated;

-- 기존 데이터 정리: 영수증이 이미 붙어 있는데 사유가 남아 있는 거래
-- (마이그레이션은 로그인 사용자 없이 실행되므로 거래 수정 트리거가 다른 값을 바꾸지 않는다)
update public.transactions t
   set no_receipt_reason = null
 where t.no_receipt_reason is not null
   and exists (select 1 from public.receipts r where r.transaction_id = t.id);
