-- 1단계 스키마 권한·흐름 테스트
-- 실행: supabase_stub.sql → migrations/*.sql → 이 파일 (psql -v ON_ERROR_STOP=1)
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------------
-- 테스트 도우미
-- ---------------------------------------------------------------------
create schema tst;
grant usage on schema tst to anon, authenticated;

create function tst.eq(actual anyelement, expected anyelement, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, actual;
  end if;
  raise notice 'ok - %', label;
end $$;

create function tst.fails(stmt text, pattern text, label text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm ilike '%' || pattern || '%' then
      raise notice 'ok - %', label;
      return;
    end if;
    raise exception 'FAIL: % (unexpected error: %)', label, sqlerrm;
  end;
  raise exception 'FAIL: % (no error raised)', label;
end $$;

create function tst.as_user(p_name text) returns void
language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claim.sub',
    (select id::text from public.profiles where name = p_name), false);
end $$;
grant execute on all functions in schema tst to anon, authenticated;

-- 결과를 세션 사이에 넘기기 위한 임시 저장소
create table tst.ids (k text primary key, v uuid);
grant all on tst.ids to authenticated;

-- ---------------------------------------------------------------------
-- 계정 (관리자가 서버에서 만든다고 가정: service role)
-- ---------------------------------------------------------------------
insert into auth.users (email, raw_user_meta_data) values
  ('u1@login.local', '{"name":"회계"}'),
  ('u2@login.local', '{"name":"선영"}'),
  ('u3@login.local', '{"name":"지환"}'),
  ('u4@login.local', '{"name":"외부인"}');

set client_min_messages = notice;
select tst.eq((select count(*) from public.profiles)::int, 4, '계정 생성 시 프로필 자동 생성');

-- ---------------------------------------------------------------------
-- 관리자: 장부, 구성원, 항목, 청구자
-- ---------------------------------------------------------------------
set role authenticated;
select tst.as_user('회계');
insert into tst.ids values ('ledger', public.create_ledger('시심나'));

select tst.eq(
  (select role::text from public.ledger_members
   where user_id = auth.uid() and ledger_id = (select v from tst.ids where k = 'ledger')),
  'admin', '장부를 만든 사람은 admin');

-- 관리자는 아직 구성원이 아닌 사람의 프로필을 볼 수 없다.
-- 실제 앱에서는 "계정 만들기"를 서버(service role)가 계정 생성 + 구성원 추가로 한 번에 처리한다.
select tst.eq((select count(*) from public.profiles)::int, 1, '관리자는 장부 밖 사용자 프로필을 볼 수 없음');
reset role;
insert into public.ledger_members (ledger_id, user_id, role)
select (select v from tst.ids where k = 'ledger'), id, 'member'
from public.profiles where name in ('선영', '지환', '외부인');
set role authenticated;
select tst.eq((select count(*) from public.profiles)::int, 4, '구성원이 된 뒤에는 이름 조회 가능');

insert into public.categories (id, ledger_id, parent_id, name)
select gen_random_uuid(), (select v from tst.ids where k = 'ledger'), null, '시심나'
returning id \gset root_
insert into public.categories (ledger_id, parent_id, name)
values ((select v from tst.ids where k = 'ledger'), :'root_id', '운영비')
returning id \gset op_
insert into public.categories (ledger_id, parent_id, name)
values ((select v from tst.ids where k = 'ledger'), :'op_id', 'CM모임')
returning id \gset cm_
insert into public.categories (ledger_id, parent_id, name)
values ((select v from tst.ids where k = 'ledger'), :'cm_id', '4CM')
returning id \gset cm4_
insert into public.categories (ledger_id, parent_id, name)
values ((select v from tst.ids where k = 'ledger'), :'cm_id', '5CM')
returning id \gset cm5_

select tst.eq((select path from public.category_paths where id = :'cm4_id'),
              '시심나/운영비/CM모임/4CM', '항목 경로');
select tst.fails(format('update public.categories set parent_id = %L where id = %L', :'cm4_id', :'op_id'),
                 '자기 자신의 하위', '항목 순환 금지');

insert into public.category_claimants (ledger_id, category_id, user_id, view_scope) values
  ((select v from tst.ids where k = 'ledger'), :'cm4_id',
   (select id from public.profiles where name = '선영'), 'own'),
  ((select v from tst.ids where k = 'ledger'), :'cm5_id',
   (select id from public.profiles where name = '지환'), 'category');

-- 회계 담당 직접 입력: 예산수령(완료, 반영일 = 거래일), 4CM 직접 지출
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
values ((select v from tst.ids where k = 'ledger'), 'budget', 'in', :'cm4_id', 75000, '1분기 4CM 예산', '2025-12-21', 'completed'),
       ((select v from tst.ids where k = 'ledger'), 'budget', 'in', :'cm5_id', 75000, '1분기 5CM 예산', '2025-12-21', 'completed'),
       ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm4_id', 10000, '회계 직접 지출', '2025-12-22', 'completed'),
       ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 20000, '회계 직접 지출(5CM)', '2025-12-22', 'completed');

select tst.eq((select posted_on from public.transactions where description = '1분기 4CM 예산'),
              '2025-12-21'::date, '회계 직접 입력은 반영일이 거래일로 채워짐');

select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'transfer', 'in', %L, 1000, 'x', '2026-01-01')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '항목 없이', '이체는 항목 없이');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, amount, description, occurred_on)
                 values (%L, 'expense', 'out', 1000, 'x', '2026-01-01')$q$,
                 (select v from tst.ids where k = 'ledger')),
                 '항목이 필요', '지출은 항목 필수');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'expense', 'in', %L, 1000, 'x', '2026-01-01')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '방향만', '지출은 나가는 방향만');

insert into public.transactions (ledger_id, kind, direction, amount, description, occurred_on, status)
values ((select v from tst.ids where k = 'ledger'), 'transfer', 'in', 4000, '오송금', '2025-12-23', 'completed');

-- ---------------------------------------------------------------------
-- 입력자: 선영 (4CM, 본인 청구만)
-- ---------------------------------------------------------------------
select tst.as_user('선영');

-- 상태·반영일을 넣어도 승인 대기로 강제
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status, posted_on)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm4_id', 27000, '4CM 모임 식사', '2026-02-09', 'completed', '2026-02-09')
returning id \gset claim_

select tst.eq((select status::text from public.transactions where id = :'claim_id'), 'pending', '입력자 청구는 승인 대기로 강제');
select tst.eq((select posted_on from public.transactions where id = :'claim_id'), null::date, '입력자는 반영일을 넣을 수 없음');

select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'expense', 'out', %L, 1000, 'x', '2026-02-09')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm5_id'),
                 '청구 권한이 없는', '지정받지 않은 항목에는 청구 불가');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'budget', 'in', %L, 1000, 'x', '2026-02-09')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '회계 담당자만', '입력자는 지출 외 유형 불가');

select tst.eq((select count(*) from public.transactions)::int, 1, '본인 청구만 조회 (회계 직접 입력 4CM 지출도 안 보임)');
select tst.eq((select count(*) from public.ledger_entries)::int, 0, '입력자는 장부(누적 잔액) 조회 불가');
select tst.fails(format($q$insert into public.categories (ledger_id, name) values (%L, '새항목')$q$,
                 (select v from tst.ids where k = 'ledger')),
                 'row-level security', '입력자는 항목 추가 불가');

select tst.eq((select remaining from public.my_claim_categories((select v from tst.ids where k = 'ledger'))),
              65000::bigint, '4CM 남은 예산 = 75,000 - 10,000');
select tst.eq((select in_review from public.my_claim_categories((select v from tst.ids where k = 'ledger'))),
              27000::bigint, '4CM 처리 중 청구 합계');

-- 승인 전에는 본인이 수정 가능
update public.transactions set amount = 28000 where id = :'claim_id';
select tst.eq((select amount from public.transactions where id = :'claim_id'), 28000::bigint, '승인 전 본인 청구 수정');

-- ---------------------------------------------------------------------
-- 입력자: 지환 (5CM, 항목 전체 조회)
-- ---------------------------------------------------------------------
select tst.as_user('지환');
select tst.eq((select count(*) from public.transactions)::int, 2, '항목 전체 조회: 5CM 거래(예산·회계 지출)는 보이고 4CM 청구는 안 보임');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 34000, '5CM 모임', '2026-02-16');

-- ---------------------------------------------------------------------
-- 외부인 (구성원이지만 지정 항목 없음)
-- ---------------------------------------------------------------------
select tst.as_user('외부인');
select tst.eq((select count(*) from public.transactions)::int, 0, '지정 항목이 없으면 거래가 안 보임');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'expense', 'out', %L, 1000, 'x', '2026-02-09')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '청구 권한이 없는', '지정 항목 없으면 청구 불가');

-- ---------------------------------------------------------------------
-- 회계 담당: 승인 → 이체(반영일 입력)
-- ---------------------------------------------------------------------
select tst.as_user('회계');
select tst.eq((select count(*) from public.transactions where status = 'pending')::int, 2, '회계 담당은 모든 청구 조회');
update public.transactions set status = 'approved' where id = :'claim_id';
select tst.eq((select reviewed_by from public.transactions where id = :'claim_id'),
              auth.uid(), '승인자 기록');

select tst.as_user('선영');
select tst.fails(format('update public.transactions set amount = 1 where id = %L', :'claim_id'),
                 '승인된 청구는', '승인 후에는 입력자 수정 불가');

select tst.as_user('회계');
update public.transactions set status = 'completed', posted_on = '2026-02-20' where id = :'claim_id';
select tst.eq((select posted_by from public.transactions where id = :'claim_id'), auth.uid(), '이체 처리자 기록');
select tst.eq((select reviewed_by from public.transactions where id = :'claim_id'), auth.uid(), '이체 후에도 승인자 유지');

select tst.eq(
  (select running_balance from public.ledger_entries order by posted_on desc, created_at desc limit 1),
  (75000 + 75000 - 10000 - 20000 + 4000 - 28000)::bigint,
  '누적 잔액 (이체일 기준, 승인 대기 청구 제외)');

-- 반려 → 입력자가 고치면 다시 승인 대기
update public.transactions set status = 'rejected', review_note = '영수증 금액과 다름'
where description = '5CM 모임';

select tst.as_user('지환');
select tst.eq((select review_note from public.transactions where description = '5CM 모임'),
              '영수증 금액과 다름', '입력자가 반려 사유 확인');
update public.transactions set amount = 30000 where description = '5CM 모임';
select tst.eq((select status::text from public.transactions where description = '5CM 모임'),
              'pending', '반려된 청구를 고치면 다시 승인 대기');

-- 소프트 삭제만 가능
update public.transactions set deleted_at = now() where description = '5CM 모임';
delete from public.transactions;  -- 정책 없음: 아무 것도 지워지지 않아야 함

select tst.as_user('회계');
select tst.eq((select count(*) from public.transactions)::int, 7, '물리 삭제 불가 (소프트 삭제 포함 7건)');
select tst.eq((select deleted_by from public.transactions where description = '5CM 모임'),
              (select id from public.profiles where name = '지환'), '삭제자 기록');
select tst.eq((select count(*) from public.audit_log where table_name = 'transactions')::int > 0,
              true, '변경 이력 기록');

-- ---------------------------------------------------------------------
-- 이름(아이디) 변경과 로그인
-- ---------------------------------------------------------------------
select tst.as_user('선영');
update public.profiles set name = '염선영' where name = '선영';
update public.profiles set name = '해킹' where name = '지환';
select tst.fails($q$update public.profiles set login_email = 'x@y' where name = '염선영'$q$,
                 '이름만', '내부 이메일은 변경 불가');
select tst.eq((select count(*) from public.audit_log)::int, 0, '입력자는 변경 이력 조회 불가');

select tst.as_user('회계');
update public.profiles set name = '황지환' where name = '지환';
select tst.eq((select array_agg(name order by name) from public.profiles)::text[],
              (select array_agg(n order by n) from unnest(array['외부인', '염선영', '황지환', '회계']) n),
              '본인·admin 만 이름 변경');

reset role;
set role anon;
select tst.eq(public.resolve_login_email(' 염선영 '), 'u2@login.local', '이름으로 로그인 이메일 찾기 (anon)');
select tst.fails($q$insert into auth.users (email) values ('a@b')$q$, 'permission denied', 'anon 은 계정 생성 불가');
reset role;
\echo 'ALL TESTS PASSED'
