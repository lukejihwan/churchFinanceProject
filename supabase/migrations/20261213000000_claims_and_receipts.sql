-- =====================================================================
-- 청구(2-4) + 영수증 첨부
--
-- 결정 사항
--   - 돈 받을 사람(payee)을 입력한 사람(created_by)과 따로 기록한다.
--     입력자는 항상 본인, 회계담당은 같은 부서 구성원 중에서 고를 수 있다(대리 청구).
--   - 사용일(occurred_on)은 오늘(한국 시간) 이후로 정할 수 없다.
--   - 영수증은 청구할 때 첨부한다. 없으면 사유(no_receipt_reason)를 적는다(앱에서 확인).
--   - 영수증은 그 거래를 볼 수 있는 사람만 본다.
--   - 승인 전에는 청구자(또는 회계담당)가 영수증을 추가·삭제할 수 있다.
--     승인 후에는 회계담당이 추가만 할 수 있고, 아무도 삭제할 수 없다(감사용).
--   - 증빙번호(receipt_no)는 부서·회계연도별로 자동 부여한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 거래: 돈 받을 사람, 영수증 없음 사유
-- ---------------------------------------------------------------------
alter table public.transactions
  add column payee_id uuid references public.profiles (id),
  add column no_receipt_reason text,
  add column is_claim boolean not null default false;

update public.transactions set payee_id = created_by where payee_id is null;
create index on public.transactions (payee_id);

comment on column public.transactions.payee_id is '돈 받을 사람(이체받을 사람). 기본은 입력한 사람';
comment on column public.transactions.no_receipt_reason is '영수증이 없을 때 사유 (분실 등)';
comment on column public.transactions.is_claim is '청구로 올라온 거래인지 (회계담당의 직접 입력과 구분)';

-- 지금까지 입력자가 올린 승인 대기·이체 대기·반려 거래는 청구로 본다
update public.transactions t set is_claim = true
where t.status <> 'completed'
   or not exists (
     select 1 from public.ledger_members m
     where m.ledger_id = t.ledger_id and m.user_id = t.created_by and m.role = 'treasurer'
   );

-- 사용일·돈 받을 사람 규칙 (transactions_guard 다음에 실행되도록 이름 순서를 맞춤)
create function public.transactions_payee_and_date()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- 관리 작업(service role)은 그대로: 돈 받을 사람만 기본값으로
  if v_uid is null then
    new.payee_id := coalesce(new.payee_id, new.created_by);
    return new;
  end if;

  if (tg_op = 'INSERT' or new.occurred_on is distinct from old.occurred_on)
     and new.occurred_on > (now() at time zone 'Asia/Seoul')::date then
    raise exception '사용일은 오늘 이후로 정할 수 없습니다';
  end if;

  if not public.is_treasurer(new.ledger_id) then
    -- 입력자는 항상 본인이 돈 받을 사람이고, 입력자가 올리는 거래는 모두 청구
    new.payee_id := case when tg_op = 'INSERT' then new.created_by else old.payee_id end;
    new.is_claim := true;
  else
    new.payee_id := coalesce(new.payee_id, new.created_by);
    if new.payee_id <> new.created_by
       and not exists (
         select 1 from public.ledger_members
         where ledger_id = new.ledger_id and user_id = new.payee_id
       ) then
      raise exception '돈 받을 사람은 이 부서 구성원이어야 합니다';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.is_claim := old.is_claim;
  end if;
  return new;
end;
$$;

create trigger transactions_payee_and_date
  before insert or update on public.transactions
  for each row execute function public.transactions_payee_and_date();

-- 돈 받을 사람도 자기 몫의 거래(대리 청구 포함)를 볼 수 있다
drop policy "회계 담당자 전체, 입력자는 지정 범위만 조회" on public.transactions;
create policy "거래 조회 권한" on public.transactions
  for select using (
    public.is_treasurer(ledger_id)
    or (
      public.is_ledger_member(ledger_id)
      and (
        created_by = auth.uid()
        or payee_id = auth.uid()
        or public.claim_scope(category_id) = 'category'
      )
    )
  );

-- ---------------------------------------------------------------------
-- 영수증
-- 파일 경로: receipts 저장소의 {ledger_id}/{transaction_id}/{파일 이름}
-- ---------------------------------------------------------------------
create table public.receipts (
  id              uuid primary key default gen_random_uuid(),
  ledger_id       uuid not null references public.ledgers (id) on delete cascade,
  transaction_id  uuid not null references public.transactions (id) on delete restrict,
  fiscal_year     int not null,
  receipt_no      int not null,
  storage_path    text not null unique,
  file_name       text,
  content_type    text,
  size_bytes      int,
  uploaded_by     uuid not null references public.profiles (id),
  created_at      timestamptz not null default now(),
  unique (ledger_id, fiscal_year, receipt_no)
);
create index on public.receipts (transaction_id);

comment on column public.receipts.receipt_no is '증빙번호. 부서·회계연도별 1부터 자동 부여';

-- 부서·회계연도·증빙번호·올린 사람을 서버에서 정한다
create function public.receipts_before_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ledger uuid;
  v_date date;
  v_start int;
begin
  select t.ledger_id, t.occurred_on, l.fiscal_year_start_month
    into v_ledger, v_date, v_start
  from public.transactions t
  join public.ledgers l on l.id = t.ledger_id
  where t.id = new.transaction_id;
  if v_ledger is null then
    raise exception '거래를 찾을 수 없습니다';
  end if;
  if split_part(new.storage_path, '/', 1) <> v_ledger::text
     or split_part(new.storage_path, '/', 2) <> new.transaction_id::text then
    raise exception '영수증 파일 경로가 거래와 맞지 않습니다';
  end if;

  new.ledger_id := v_ledger;
  new.fiscal_year := public.fiscal_year_of(v_start, v_date);
  if auth.uid() is not null then
    new.uploaded_by := auth.uid();
  end if;

  -- 동시에 여러 장을 올려도 번호가 겹치지 않게 부서·연도 단위로 잠근다
  perform pg_advisory_xact_lock(hashtext('receipt:' || v_ledger::text || ':' || new.fiscal_year));
  select coalesce(max(receipt_no), 0) + 1 into new.receipt_no
  from public.receipts
  where ledger_id = v_ledger and fiscal_year = new.fiscal_year;
  return new;
end;
$$;

create trigger receipts_before_insert
  before insert on public.receipts
  for each row execute function public.receipts_before_insert();

create trigger audit_receipts after insert or delete on public.receipts
  for each row execute function public.write_audit_log();

alter table public.receipts enable row level security;

-- 보기: 그 거래를 볼 수 있는 사람 (거래 테이블의 권한 규칙이 그대로 적용됨)
create policy "영수증 조회" on public.receipts
  for select using (
    exists (select 1 from public.transactions t where t.id = transaction_id)
  );

-- 추가: 승인 전 본인 청구, 또는 그 부서 회계담당(승인 후 보충 포함)
create policy "영수증 추가" on public.receipts
  for insert with check (
    exists (
      select 1 from public.transactions t
      where t.id = transaction_id
        and t.deleted_at is null
        and (
          public.is_treasurer(t.ledger_id)
          or (t.created_by = auth.uid() and t.status in ('pending', 'rejected'))
        )
    )
  );

-- 삭제: 승인 전에만, 청구한 본인 또는 회계담당. 승인 후에는 아무도 못 지운다.
create policy "영수증 삭제 (승인 전)" on public.receipts
  for delete using (
    exists (
      select 1 from public.transactions t
      where t.id = transaction_id
        and t.status in ('pending', 'rejected')
        and (t.created_by = auth.uid() or public.is_treasurer(t.ledger_id))
    )
  );

grant select, insert, delete on public.receipts to authenticated;
grant all on public.receipts to service_role;

-- ---------------------------------------------------------------------
-- 영수증 파일 저장소 (Supabase Storage). storage 스키마가 있는 곳에서만 적용한다.
-- ---------------------------------------------------------------------
do $do$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage 스키마가 없어 영수증 저장소 설정을 건너뜁니다';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'receipts', 'receipts', false,
    10 * 1024 * 1024,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf']
  )
  on conflict (id) do nothing;

  -- 보기: 영수증으로 등록된 파일 중 볼 수 있는 것
  execute $p$
    create policy "영수증 파일 조회" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'receipts'
        and exists (select 1 from public.receipts r where r.storage_path = name)
      )
  $p$;

  -- 올리기: 영수증을 추가할 수 있는 거래의 폴더에만
  execute $p$
    create policy "영수증 파일 올리기" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'receipts'
        and exists (
          select 1 from public.transactions t
          where t.id::text = (storage.foldername(name))[2]
            and t.ledger_id::text = (storage.foldername(name))[1]
            and t.deleted_at is null
            and (
              public.is_treasurer(t.ledger_id)
              or (t.created_by = auth.uid() and t.status in ('pending', 'rejected'))
            )
        )
      )
  $p$;

  -- 지우기: 승인 전 거래의 파일만, 청구한 본인 또는 회계담당
  execute $p$
    create policy "영수증 파일 지우기 (승인 전)" on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'receipts'
        and exists (
          select 1 from public.transactions t
          where t.id::text = (storage.foldername(name))[2]
            and t.status in ('pending', 'rejected')
            and (t.created_by = auth.uid() or public.is_treasurer(t.ledger_id))
        )
      )
  $p$;
end
$do$;
