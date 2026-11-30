-- =====================================================================
-- 교회 부서 회계 장부: 1단계 스키마
-- (로그인, 구성원·권한, 항목, 항목별 청구자, 거래·청구, 변경 이력)
--
-- Supabase(PostgreSQL 15+) 기준. auth.users / auth.uid() 를 사용한다.
-- 금액은 원 단위 정수(bigint), 항상 양수로 저장하고 방향은 direction 으로 구분한다.
-- 영수증(2단계)과 보고서(4단계)는 이후 마이그레이션에서 추가한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 열거형
-- ---------------------------------------------------------------------
create type public.member_role as enum ('admin', 'treasurer', 'member');
create type public.txn_direction as enum ('in', 'out');
create type public.txn_status as enum (
  'pending',    -- 청구됨 (승인 대기)
  'approved',   -- 승인됨 (이체 대기)
  'completed',  -- 완료 (통장에 반영됨, posted_on 필수)
  'rejected'    -- 반려됨
);
create type public.claim_view_scope as enum (
  'own',        -- 본인이 올린 청구만 조회
  'category'    -- 해당 항목의 모든 거래 조회
);

-- ---------------------------------------------------------------------
-- 거래 유형 (확장 가능하도록 테이블로 관리)
-- ---------------------------------------------------------------------
create table public.transaction_kinds (
  code               text primary key check (code ~ '^[a-z_]+$'),
  label              text not null,
  direction_rule     text not null check (direction_rule in ('in', 'out', 'both')),
  requires_category  boolean not null default true,   -- false 면 항목 없이 기록
  counts_in_report   boolean not null default true,   -- false 면 수입·지출 집계에서 제외 (잔액에는 반영)
  claimable          boolean not null default false,  -- 입력자(청구자)가 사용할 수 있는 유형
  sort_order         int not null default 0,
  is_active          boolean not null default true
);

insert into public.transaction_kinds
  (code, label, direction_rule, requires_category, counts_in_report, claimable, sort_order)
values
  ('budget',   '예산수령',  'in',   true,  true,  false, 10),
  ('dues',     '회비',      'in',   true,  true,  false, 20),
  ('income',   '기타수입',  'in',   true,  true,  false, 30),
  ('expense',  '지출',      'out',  true,  true,  true,  40),
  ('refund',   '환불',      'both', true,  true,  false, 50),
  ('transfer', '이체',      'both', false, false, false, 60);

comment on table public.transaction_kinds is
  '거래 유형. transfer(이체)는 오송금·오송금 반환·본교회 헌금 이체처럼 통과하는 돈';

-- ---------------------------------------------------------------------
-- 장부 (부서 단위. 한 시스템에 여러 부서 장부를 둘 수 있다)
-- ---------------------------------------------------------------------
create table public.ledgers (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (length(trim(name)) > 0),
  fiscal_year_start_month  smallint not null default 12
                           check (fiscal_year_start_month between 1 and 12),
  created_at               timestamptz not null default now()
);
comment on column public.ledgers.fiscal_year_start_month is
  '회계연도 시작 월. 12면 2025-12-01 ~ 2026-11-30 이 2026 회계연도';

-- ---------------------------------------------------------------------
-- 사용자 프로필 (auth.users 와 1:1)
-- 로그인은 "이름 + 비밀번호". Supabase Auth 는 이메일이 필요하므로
-- 관리자가 계정을 만들 때 내부용 이메일(login_email)을 자동 생성하고,
-- 로그인 화면에서는 이름으로 login_email 을 찾아 로그인한다.
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  login_email  text not null unique,
  created_at   timestamptz not null default now()
);
create unique index profiles_name_unique on public.profiles (lower(name));

-- ---------------------------------------------------------------------
-- 장부 구성원과 권한
--   admin     : 구성원 계정·권한 관리 + treasurer 권한 전부
--   treasurer : 항목·청구자 관리, 장부 전체 조회, 청구 승인/반려/이체 처리
--   member    : 지정받은 항목에만 지출 청구, 지정 범위 안에서만 조회
-- ---------------------------------------------------------------------
create table public.ledger_members (
  id         uuid primary key default gen_random_uuid(),
  ledger_id  uuid not null references public.ledgers (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       public.member_role not null default 'member',
  joined_at  timestamptz not null default now(),
  unique (ledger_id, user_id)
);
create index on public.ledger_members (user_id);

-- ---------------------------------------------------------------------
-- 항목 (계층형: 시심나 / 운영비 / CM모임 / 4CM)
-- 사용 중인 항목은 삭제할 수 없고 is_active=false 로 숨긴다.
-- ---------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  ledger_id   uuid not null references public.ledgers (id) on delete cascade,
  parent_id   uuid references public.categories (id) on delete restrict,
  name        text not null check (length(trim(name)) > 0 and position('/' in name) = 0),
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique nulls not distinct (ledger_id, parent_id, name)
);
create index on public.categories (ledger_id);
create index on public.categories (parent_id);

-- ---------------------------------------------------------------------
-- 항목별 청구자 지정
-- 지정한 항목과 그 하위 항목에 청구할 수 있다.
-- view_scope 로 "본인 청구만" / "항목 전체 거래" 조회 범위를 정한다.
-- ---------------------------------------------------------------------
create table public.category_claimants (
  id           uuid primary key default gen_random_uuid(),
  ledger_id    uuid not null references public.ledgers (id) on delete cascade,
  category_id  uuid not null references public.categories (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  view_scope   public.claim_view_scope not null default 'own',
  created_at   timestamptz not null default now(),
  unique (category_id, user_id)
);
create index on public.category_claimants (user_id);

-- ---------------------------------------------------------------------
-- 거래 (청구 포함)
--   occurred_on : 사용일·거래일 (영수증 날짜)
--   posted_on   : 통장 반영일 (청구는 회계 담당의 이체일). 잔액은 이 날짜 기준
-- ---------------------------------------------------------------------
create table public.transactions (
  id           uuid primary key default gen_random_uuid(),
  ledger_id    uuid not null references public.ledgers (id) on delete cascade,
  kind         text not null references public.transaction_kinds (code),
  direction    public.txn_direction not null,
  category_id  uuid references public.categories (id) on delete restrict,
  amount       bigint not null check (amount > 0),
  description  text not null check (length(trim(description)) > 0),
  memo         text,
  occurred_on  date not null,
  posted_on    date,
  status       public.txn_status not null default 'pending',
  created_by   uuid not null references public.profiles (id),
  reviewed_by  uuid references public.profiles (id),
  reviewed_at  timestamptz,
  review_note  text,               -- 반려 사유 등
  posted_by    uuid references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,        -- 삭제는 소프트 삭제만 허용
  deleted_by   uuid references public.profiles (id),

  constraint transactions_posted_when_completed
    check ((status = 'completed') = (posted_on is not null))
);
create index on public.transactions (ledger_id, posted_on) where deleted_at is null;
create index on public.transactions (ledger_id, status) where deleted_at is null;
create index on public.transactions (category_id);
create index on public.transactions (created_by);

-- ---------------------------------------------------------------------
-- 변경 이력 (누가 언제 무엇을 바꿨는지)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  ledger_id   uuid,
  table_name  text not null,
  row_id      uuid not null,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index on public.audit_log (ledger_id, changed_at desc);
create index on public.audit_log (table_name, row_id);


-- =====================================================================
-- 권한 헬퍼 함수 (RLS 정책 안에서 사용. 재귀 RLS 를 피하려고 security definer)
-- =====================================================================
create function public.is_ledger_member(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = auth.uid()
  );
$$;

create function public.is_ledger_admin(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = auth.uid() and role = 'admin'
  );
$$;

create function public.is_treasurer(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = auth.uid()
      and role in ('treasurer', 'admin')
  );
$$;

-- 이 항목(또는 상위 항목)에 현재 사용자가 청구자로 지정돼 있으면 조회 범위를 돌려준다.
-- 여러 지정이 겹치면 넓은 범위('category')가 우선. 지정이 없으면 null.
create function public.claim_scope(p_category_id uuid)
returns public.claim_view_scope
language sql stable security definer set search_path = ''
as $$
  with recursive ancestors as (
    select c.id, c.parent_id from public.categories c where c.id = p_category_id
    union all
    select c.id, c.parent_id
    from public.categories c join ancestors a on c.id = a.parent_id
  )
  select max(cc.view_scope)
  from public.category_claimants cc
  join ancestors a on a.id = cc.category_id
  join public.ledger_members m
    on m.ledger_id = cc.ledger_id and m.user_id = cc.user_id
  where cc.user_id = auth.uid();
$$;


-- =====================================================================
-- 회계연도
-- =====================================================================
create function public.fiscal_year_of(p_start_month int, p_date date)
returns int
language sql immutable
as $$
  select case
    when p_start_month = 1 then extract(year from p_date)::int
    when extract(month from p_date) >= p_start_month then extract(year from p_date)::int + 1
    else extract(year from p_date)::int
  end;
$$;

create function public.fiscal_year_range(p_ledger_id uuid, p_fiscal_year int,
                                         out start_date date, out end_date date)
language sql stable
as $$
  select
    case when l.fiscal_year_start_month = 1
         then make_date(p_fiscal_year, 1, 1)
         else make_date(p_fiscal_year - 1, l.fiscal_year_start_month, 1) end,
    (case when l.fiscal_year_start_month = 1
          then make_date(p_fiscal_year + 1, 1, 1)
          else make_date(p_fiscal_year, l.fiscal_year_start_month, 1) end - 1)
  from public.ledgers l
  where l.id = p_ledger_id;
$$;


-- =====================================================================
-- 로그인 (이름 → 내부 이메일). 로그인 전이라 anon 도 호출할 수 있다.
-- =====================================================================
create function public.resolve_login_email(p_name text)
returns text
language sql stable security definer set search_path = ''
as $$
  select login_email from public.profiles where lower(name) = lower(trim(p_name));
$$;


-- =====================================================================
-- 트리거
-- =====================================================================

-- 계정 생성 시 프로필 자동 생성 (관리자가 user_metadata.name 을 넣어 만든다)
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, name, login_email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
             split_part(new.email, '@', 1)),
    new.email
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 프로필: 이름만 바꿀 수 있다
create function public.profiles_guard()
returns trigger
language plpgsql
as $$
begin
  new.name := trim(new.name);
  if auth.uid() is not null
     and (new.id <> old.id or new.login_email <> old.login_email or new.created_at <> old.created_at) then
    raise exception '이름만 바꿀 수 있습니다';
  end if;
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.profiles_guard();

-- 항목: 같은 장부의 부모만 허용, 순환 금지
create function public.categories_validate()
returns trigger
language plpgsql
as $$
declare
  v_parent_ledger uuid;
  v_cursor uuid;
begin
  if tg_op = 'UPDATE' and new.ledger_id <> old.ledger_id then
    raise exception '항목의 장부는 바꿀 수 없습니다';
  end if;

  if new.parent_id is not null then
    select ledger_id into v_parent_ledger from public.categories where id = new.parent_id;
    if v_parent_ledger is distinct from new.ledger_id then
      raise exception '상위 항목은 같은 장부에 있어야 합니다';
    end if;

    v_cursor := new.parent_id;
    while v_cursor is not null loop
      if v_cursor = new.id then
        raise exception '항목을 자기 자신의 하위로 옮길 수 없습니다';
      end if;
      select parent_id into v_cursor from public.categories where id = v_cursor;
    end loop;
  end if;
  return new;
end;
$$;

create trigger categories_validate
  before insert or update on public.categories
  for each row execute function public.categories_validate();

-- 청구자 지정: 같은 장부의 항목·구성원만
create function public.category_claimants_validate()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.categories
                 where id = new.category_id and ledger_id = new.ledger_id) then
    raise exception '항목이 이 장부에 속하지 않습니다';
  end if;
  if not exists (select 1 from public.ledger_members
                 where ledger_id = new.ledger_id and user_id = new.user_id) then
    raise exception '장부 구성원만 청구자로 지정할 수 있습니다';
  end if;
  return new;
end;
$$;

create trigger category_claimants_validate
  before insert or update on public.category_claimants
  for each row execute function public.category_claimants_validate();

-- 거래: 유형·항목 검증과 입력자·상태·검토·이체 정보를 서버에서 강제
create function public.transactions_guard()
returns trigger
language plpgsql
as $$
declare
  v_uid uuid := auth.uid();
  v_is_treasurer boolean;
  v_kind public.transaction_kinds%rowtype;
  v_cat_ledger uuid;
begin
  -- 유형 검증
  select * into v_kind from public.transaction_kinds where code = new.kind;
  if tg_op = 'INSERT' or new.kind <> old.kind then
    if not v_kind.is_active then
      raise exception '사용하지 않는 거래 유형입니다: %', v_kind.label;
    end if;
  end if;
  if v_kind.direction_rule <> 'both' and new.direction::text <> v_kind.direction_rule then
    raise exception '% 은(는) % 방향만 가능합니다', v_kind.label,
      case v_kind.direction_rule when 'in' then '수입' else '지출' end;
  end if;
  if v_kind.requires_category and new.category_id is null then
    raise exception '% 은(는) 항목이 필요합니다', v_kind.label;
  end if;
  if not v_kind.requires_category and new.category_id is not null then
    raise exception '% 은(는) 항목 없이 기록합니다', v_kind.label;
  end if;

  -- 항목은 같은 장부
  if new.category_id is not null then
    select ledger_id into v_cat_ledger from public.categories where id = new.category_id;
    if v_cat_ledger is distinct from new.ledger_id then
      raise exception '항목이 이 장부에 속하지 않습니다';
    end if;
  end if;

  -- 관리 스크립트(service role)는 그대로 통과
  if v_uid is null then
    return new;
  end if;

  v_is_treasurer := public.is_treasurer(new.ledger_id);

  if tg_op = 'UPDATE' then
    if new.ledger_id <> old.ledger_id
       or new.created_by <> old.created_by
       or new.created_at <> old.created_at then
      raise exception '장부·입력자·입력일시는 바꿀 수 없습니다';
    end if;
  end if;

  if not v_is_treasurer then
    -- ===== 입력자(청구자) =====
    if tg_op = 'UPDATE' then
      if old.created_by <> v_uid then
        raise exception '본인이 올린 청구만 수정할 수 있습니다';
      end if;
      if old.status not in ('pending', 'rejected') then
        raise exception '승인된 청구는 회계 담당자만 수정할 수 있습니다';
      end if;
      if old.deleted_at is not null then
        raise exception '삭제된 청구는 회계 담당자만 복구할 수 있습니다';
      end if;
    end if;
    if not v_kind.claimable then
      raise exception '% 은(는) 회계 담당자만 입력할 수 있습니다', v_kind.label;
    end if;
    if public.claim_scope(new.category_id) is null then
      raise exception '청구 권한이 없는 항목입니다';
    end if;

    if tg_op = 'INSERT' then
      new.created_by := v_uid;
    end if;
    -- 새 청구든 수정이든 (반려된 것 포함) 다시 승인 대기로
    new.status := 'pending';
    new.posted_on := null;
    new.posted_by := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
  else
    -- ===== 회계 담당자 =====
    if tg_op = 'INSERT' then
      new.created_by := v_uid;
      -- 회계 담당자가 직접 입력하는 거래는 기본이 "완료"
      if new.status = 'completed' and new.posted_on is null then
        new.posted_on := new.occurred_on;
      end if;
    end if;

    if new.status = 'completed' then
      if new.posted_on is null then
        new.posted_on := current_date;
      end if;
      if tg_op = 'INSERT' or old.status <> 'completed' or new.posted_on <> old.posted_on then
        new.posted_by := v_uid;
      end if;
    else
      new.posted_on := null;
      new.posted_by := null;
    end if;

    -- 검토자: 승인 대기에서 벗어나거나 반려할 때 기록
    if new.status = 'pending' then
      new.reviewed_by := null;
      new.reviewed_at := null;
    elsif tg_op = 'INSERT'
          or (new.status <> old.status and (old.status = 'pending' or new.status = 'rejected')) then
      new.reviewed_by := v_uid;
      new.reviewed_at := now();
    else
      new.reviewed_by := old.reviewed_by;
      new.reviewed_at := old.reviewed_at;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.deleted_at := null;
    new.deleted_by := null;
  elsif new.deleted_at is not null and old.deleted_at is null then
    new.deleted_at := now();
    new.deleted_by := v_uid;
  elsif new.deleted_at is null and old.deleted_at is not null then
    if not v_is_treasurer then
      raise exception '삭제된 청구는 회계 담당자만 복구할 수 있습니다';
    end if;
    new.deleted_by := null;
  else
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger transactions_guard
  before insert or update on public.transactions
  for each row execute function public.transactions_guard();

-- 변경 이력 기록
create function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (ledger_id, table_name, row_id, action, old_data, new_data, changed_by)
  values (
    (v_row ->> 'ledger_id')::uuid,
    tg_table_name,
    (v_row ->> 'id')::uuid,
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;

create trigger audit_transactions after insert or update or delete on public.transactions
  for each row execute function public.write_audit_log();
create trigger audit_categories after insert or update or delete on public.categories
  for each row execute function public.write_audit_log();
create trigger audit_category_claimants after insert or update or delete on public.category_claimants
  for each row execute function public.write_audit_log();
create trigger audit_ledger_members after insert or update or delete on public.ledger_members
  for each row execute function public.write_audit_log();


-- =====================================================================
-- 장부 생성 RPC (만든 사람이 admin 이 된다)
-- =====================================================================
create function public.create_ledger(p_name text, p_fiscal_year_start_month int default 12)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다';
  end if;
  insert into public.ledgers (name, fiscal_year_start_month)
  values (p_name, p_fiscal_year_start_month)
  returning id into v_id;
  insert into public.ledger_members (ledger_id, user_id, role)
  values (v_id, auth.uid(), 'admin');
  return v_id;
end;
$$;


-- =====================================================================
-- RLS (행 단위 권한)
-- =====================================================================
alter table public.transaction_kinds  enable row level security;
alter table public.ledgers            enable row level security;
alter table public.profiles           enable row level security;
alter table public.ledger_members     enable row level security;
alter table public.categories         enable row level security;
alter table public.category_claimants enable row level security;
alter table public.transactions       enable row level security;
alter table public.audit_log          enable row level security;

-- 거래 유형 (조회만. 추가·변경은 관리 스크립트로)
create policy "로그인 사용자는 거래 유형 조회" on public.transaction_kinds
  for select to authenticated using (true);

-- 장부
create policy "구성원은 장부 조회" on public.ledgers
  for select using (public.is_ledger_member(id));
create policy "admin 은 장부 수정" on public.ledgers
  for update using (public.is_ledger_admin(id)) with check (public.is_ledger_admin(id));

-- 프로필
create policy "본인 또는 같은 장부 구성원 프로필 조회" on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1 from public.ledger_members me
      join public.ledger_members other on other.ledger_id = me.ledger_id
      where me.user_id = auth.uid() and other.user_id = profiles.id
    )
  );
create policy "본인 또는 admin 은 이름 변경" on public.profiles
  for update using (
    id = auth.uid()
    or exists (
      select 1 from public.ledger_members target
      where target.user_id = profiles.id and public.is_ledger_admin(target.ledger_id)
    )
  );

-- 구성원 (계정 생성은 서버에서 service role 로 처리)
create policy "본인 소속 또는 회계 담당자는 구성원 조회" on public.ledger_members
  for select using (user_id = auth.uid() or public.is_treasurer(ledger_id));
create policy "admin 은 구성원 추가" on public.ledger_members
  for insert with check (public.is_ledger_admin(ledger_id));
create policy "admin 은 구성원 권한 변경" on public.ledger_members
  for update using (public.is_ledger_admin(ledger_id))
  with check (public.is_ledger_admin(ledger_id));
create policy "admin 은 구성원 제거" on public.ledger_members
  for delete using (public.is_ledger_admin(ledger_id));

-- 항목 (이름은 구성원 모두 조회 가능. 금액은 거래 권한으로 따로 막는다)
create policy "구성원은 항목 조회" on public.categories
  for select using (public.is_ledger_member(ledger_id));
create policy "회계 담당자는 항목 추가" on public.categories
  for insert with check (public.is_treasurer(ledger_id));
create policy "회계 담당자는 항목 수정" on public.categories
  for update using (public.is_treasurer(ledger_id)) with check (public.is_treasurer(ledger_id));
create policy "회계 담당자는 미사용 항목 삭제" on public.categories
  for delete using (public.is_treasurer(ledger_id));

-- 청구자 지정
create policy "본인 지정 또는 회계 담당자 조회" on public.category_claimants
  for select using (user_id = auth.uid() or public.is_treasurer(ledger_id));
create policy "회계 담당자는 청구자 지정" on public.category_claimants
  for insert with check (public.is_treasurer(ledger_id));
create policy "회계 담당자는 청구자 지정 변경" on public.category_claimants
  for update using (public.is_treasurer(ledger_id)) with check (public.is_treasurer(ledger_id));
create policy "회계 담당자는 청구자 지정 해제" on public.category_claimants
  for delete using (public.is_treasurer(ledger_id));

-- 거래 (DELETE 정책 없음: 소프트 삭제만 가능)
create policy "회계 담당자 전체, 입력자는 지정 범위만 조회" on public.transactions
  for select using (
    public.is_treasurer(ledger_id)
    or (
      public.is_ledger_member(ledger_id)
      and (created_by = auth.uid() or public.claim_scope(category_id) = 'category')
    )
  );
create policy "구성원은 거래 입력 (세부 검증은 트리거)" on public.transactions
  for insert with check (public.is_ledger_member(ledger_id));
create policy "본인 청구 또는 회계 담당자 수정" on public.transactions
  for update using (
    public.is_treasurer(ledger_id)
    or (public.is_ledger_member(ledger_id) and created_by = auth.uid())
  )
  with check (public.is_ledger_member(ledger_id));

-- 변경 이력 (조회만, 쓰기는 트리거가 함)
create policy "회계 담당자는 변경 이력 조회" on public.audit_log
  for select using (ledger_id is not null and public.is_treasurer(ledger_id));


-- =====================================================================
-- 조회용 뷰 / 함수
-- =====================================================================

-- 항목 전체 경로 ("시심나/운영비/CM모임")
create view public.category_paths with (security_invoker = true) as
with recursive tree as (
  select c.id, c.ledger_id, c.parent_id, c.name, c.is_active,
         c.name::text as path, 1 as depth,
         array[lpad(c.sort_order::text, 6, '0') || c.name] as sort_path
  from public.categories c
  where c.parent_id is null
  union all
  select c.id, c.ledger_id, c.parent_id, c.name, c.is_active,
         tree.path || '/' || c.name, tree.depth + 1,
         tree.sort_path || (lpad(c.sort_order::text, 6, '0') || c.name)
  from public.categories c
  join tree on c.parent_id = tree.id
)
select * from tree;

-- 거래 장부: 완료된 거래를 통장 반영일 순으로, 누적 잔액 포함 (회계 담당자 전용)
create view public.ledger_entries with (security_invoker = true) as
select
  t.id, t.ledger_id, t.posted_on, t.occurred_on, t.kind, k.label as kind_label,
  t.direction, t.category_id, cp.path as category_path,
  t.description, t.memo, t.amount,
  case when t.direction = 'in' then t.amount else -t.amount end as signed_amount,
  (sum(case when t.direction = 'in' then t.amount else -t.amount end)
    over (partition by t.ledger_id
          order by t.posted_on, t.created_at, t.id
          rows between unbounded preceding and current row))::bigint as running_balance,
  t.created_by, t.created_at
from public.transactions t
join public.transaction_kinds k on k.code = t.kind
left join public.category_paths cp on cp.id = t.category_id
where t.deleted_at is null
  and t.status = 'completed'
  and public.is_treasurer(t.ledger_id);

-- 내 청구 항목별 예산 현황 (입력자용. 지정 범위와 상관없이 합계만 보여준다)
--   received  : 그 항목(하위 포함)에 들어온 돈 (집계 대상 수입)
--   spent     : 완료된 지출
--   in_review : 승인 대기 + 이체 대기 중인 청구 합계
--   remaining : received - spent
create function public.my_claim_categories(p_ledger_id uuid)
returns table (
  category_id uuid, path text, view_scope public.claim_view_scope,
  received bigint, spent bigint, in_review bigint, remaining bigint
)
language sql stable security definer set search_path = ''
as $$
  with recursive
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
  group by mine.category_id, paths.path, mine.view_scope
  order by paths.path;
$$;


-- =====================================================================
-- 접근 권한
-- Supabase 프로젝트의 "새 테이블 자동 공개" 설정과 상관없이 동작하도록 직접 부여한다.
-- 실제로 누가 어떤 행을 읽고 쓰는지는 위의 RLS 정책과 트리거가 제한한다.
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

-- 로그인 전(anon)에는 이름으로 로그인 이메일을 찾는 함수만 쓸 수 있다.
revoke execute on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;
