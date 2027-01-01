-- =====================================================================
-- 항목별 통계 화면(/stats)용 집계 함수
--
--   - 회계담당(또는 전체 관리자)만 볼 수 있는 항목별 통계를 회계연도 단위로 돌려준다.
--   - p_fiscal_year 가 null 이면 한국 시간 오늘이 속한 현재 회계연도를 쓴다.
--   - 날짜 기준은 청구 화면의 남은 예산(my_claim_categories)과 같다.
--       완료된 거래        : 이체일(posted_on)
--       처리 대기 중인 청구 : 사용일(occurred_on), 이전 방식의 'approved' 상태 포함
--   - 삭제된 거래, 반려된 거래, 보고 집계에서 빠지는 유형(이체)은 세지 않는다.
--   - 돌려주는 금액은 그 항목에 "직접" 기록된 거래만 센다. 하위 항목 합산은 화면에서 한다.
--   - 항목이 없는 거래는 category_id 가 null 인 한 줄로 돌려준다.
--   - 함수는 만든 사람의 권한으로 실행되므로(security definer) 권한 검사는 함수 안에서 한다.
-- =====================================================================

create function public.category_stats(p_ledger_id uuid, p_fiscal_year int default null)
returns table (
  category_id uuid,
  fiscal_year int,
  budget_in bigint,
  dues_in bigint,
  other_in bigint,
  refund_out bigint,
  expense_out bigint,
  refund_in bigint,
  pending_out bigint,
  first_fiscal_year int
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_start_month smallint;
  v_current int;
  v_year int;
  v_start date;
  v_end date;
  v_first int;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다';
  end if;
  if not public.is_treasurer(p_ledger_id) then
    raise exception '통계는 해당 장부의 회계담당 또는 전체 관리자만 볼 수 있습니다';
  end if;

  select l.fiscal_year_start_month into v_start_month
  from public.ledgers l where l.id = p_ledger_id;
  if v_start_month is null then
    raise exception '장부를 찾을 수 없습니다';
  end if;

  v_current := public.fiscal_year_of(v_start_month, (now() at time zone 'Asia/Seoul')::date);
  v_year := coalesce(p_fiscal_year, v_current);
  if v_year < 1 or v_year > v_current then
    raise exception '회계연도가 올바르지 않습니다';
  end if;

  select r.start_date, r.end_date into v_start, v_end
  from public.fiscal_year_range(p_ledger_id, v_year) r;

  -- 가장 오래된 거래가 속한 회계연도 (회계연도 선택 목록의 시작)
  select min(public.fiscal_year_of(
           v_start_month,
           case when t.status = 'completed' then t.posted_on else t.occurred_on end))
    into v_first
  from public.transactions t
  where t.ledger_id = p_ledger_id
    and t.deleted_at is null
    and t.status in ('completed', 'pending', 'approved');
  v_first := least(coalesce(v_first, v_current), v_current);

  return query
  with tx as (
    select t.category_id, t.kind, t.direction, t.status, t.amount
    from public.transactions t
    where t.ledger_id = p_ledger_id
      and t.deleted_at is null
      and t.status in ('completed', 'pending', 'approved')
      and exists (select 1 from public.transaction_kinds k
                  where k.code = t.kind and k.counts_in_report)
      and (case when t.status = 'completed' then t.posted_on else t.occurred_on end)
          between v_start and v_end
  ),
  agg as (
    select
      tx.category_id as cid,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.kind = 'budget' and tx.direction = 'in'), 0) as budget_in,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.kind = 'dues' and tx.direction = 'in'), 0) as dues_in,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.kind = 'income' and tx.direction = 'in'), 0) as other_in,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.kind = 'refund' and tx.direction = 'out'), 0) as refund_out,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.direction = 'out' and tx.kind <> 'refund'), 0) as expense_out,
      coalesce(sum(tx.amount) filter (where tx.status = 'completed' and tx.kind = 'refund' and tx.direction = 'in'), 0) as refund_in,
      coalesce(sum(tx.amount) filter (where tx.status in ('pending', 'approved') and tx.direction = 'out'), 0) as pending_out
    from tx
    group by tx.category_id
  ),
  rows_ as (
    select c.id as cid from public.categories c where c.ledger_id = p_ledger_id
    union
    select a.cid from agg a
  )
  select
    r.cid,
    v_year,
    coalesce(a.budget_in, 0)::bigint,
    coalesce(a.dues_in, 0)::bigint,
    coalesce(a.other_in, 0)::bigint,
    coalesce(a.refund_out, 0)::bigint,
    coalesce(a.expense_out, 0)::bigint,
    coalesce(a.refund_in, 0)::bigint,
    coalesce(a.pending_out, 0)::bigint,
    v_first
  from rows_ r
  left join agg a on a.cid is not distinct from r.cid;
end;
$$;

revoke execute on function public.category_stats(uuid, int) from public, anon;
grant execute on function public.category_stats(uuid, int) to authenticated;
