-- =====================================================================
-- 청구 항목 남은 예산을 현재 회계연도 기준으로 계산
--
-- 항목별 남은 예산 (이월 없음)
--   - 지금까지는 전체 기간을 합쳐서 계산했다. 이제 그 장부의 "현재 회계연도"
--     (한국 시간 오늘 기준)에 속하는 거래만 센다. 지난 회계연도 잔액은 이월하지 않는다.
--   - 날짜 기준은 장부 연도별 보기·엑셀 내보내기와 같게 맞춘다.
--       완료된 거래        : 이체일(posted_on)
--       처리 대기 중인 청구 : 아직 이체일이 없으므로 사용일(occurred_on)
--   - 함수 이름·인자·돌려주는 칸은 그대로 둔다 (create or replace).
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
