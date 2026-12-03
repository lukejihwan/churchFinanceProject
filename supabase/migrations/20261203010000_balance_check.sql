-- =====================================================================
-- 통장 잔고 확인
--
-- 결정 사항
--   - 청구는 예산이 없어도 언제든 올릴 수 있다.
--   - 이체 처리(완료)를 포함해 장부 잔액을 줄이는 변경은 통장 잔고(장부 전체 잔액)가
--     0 아래로 내려가지 않을 때만 허용한다. 항목 예산이 아니라 장부 전체 기준이다.
--   - 그래서 예산을 아직 받지 않은 항목의 청구도 통장에 돈이 있으면 이체할 수 있다
--     (그 항목은 "선지급" 상태로 마이너스가 된다).
--   - 관리 작업(service role: 기존 데이터 옮기기 등)은 예외.
--
-- 장부 잔액 = 완료(completed)되고 삭제되지 않은 거래의 (들어온 돈 - 나간 돈)
-- =====================================================================

create function public.transaction_balance_effect(
  p_status public.txn_status, p_deleted_at timestamptz,
  p_direction public.txn_direction, p_amount bigint)
returns bigint
language sql immutable
as $$
  select case
    when p_status = 'completed' and p_deleted_at is null
      then case when p_direction = 'in' then p_amount else -p_amount end
    else 0
  end;
$$;

create function public.transactions_check_balance()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old bigint := 0;
  v_new bigint;
  v_balance bigint;
begin
  if auth.uid() is null then
    return null;
  end if;

  v_new := public.transaction_balance_effect(new.status, new.deleted_at, new.direction, new.amount);
  if tg_op = 'UPDATE' then
    v_old := public.transaction_balance_effect(old.status, old.deleted_at, old.direction, old.amount);
  end if;

  -- 잔액이 줄어드는 변경만 확인한다
  if v_new >= v_old then
    return null;
  end if;

  -- 동시에 여러 건을 이체해도 잔액 확인이 겹치지 않게 장부 단위로 잠근다
  perform pg_advisory_xact_lock(hashtext('balance:' || new.ledger_id::text));

  select coalesce(sum(public.transaction_balance_effect(status, deleted_at, direction, amount)), 0)
    into v_balance
  from public.transactions
  where ledger_id = new.ledger_id;

  if v_balance < 0 then
    raise exception '통장 잔액이 부족합니다. 처리하면 잔액이 %원이 됩니다.',
      to_char(v_balance, 'FM999,999,999,999');
  end if;
  return null;
end;
$$;

create constraint trigger transactions_check_balance
  after insert or update on public.transactions
  for each row execute function public.transactions_check_balance();
