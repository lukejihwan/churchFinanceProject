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
-- 권한과 상관없이 이름으로 사용자 ID 찾기 (테스트 준비용)
create function tst.uid(p_name text) returns uuid
language sql security definer as $$ select id from public.profiles where name = p_name $$;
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
  ('u4@login.local', '{"name":"외부인"}'),
  ('u5@login.local', '{"name":"관리자"}'),
  ('u6@login.local', '{"name":"찬양회계"}');

set client_min_messages = notice;
select tst.eq((select count(*) from public.profiles)::int, 6, '계정 생성 시 프로필 자동 생성');

-- ---------------------------------------------------------------------
-- 전체 관리자: 부서(장부) 만들기
-- ---------------------------------------------------------------------
-- 첫 전체 관리자는 처음 설정 화면(서버, service role)이 만든다
insert into public.super_admins (user_id) select id from public.profiles where name = '관리자';

set role authenticated;
select tst.as_user('회계');
select tst.fails($q$select public.create_ledger('몰래')$q$, '전체 관리자만', '일반 사용자는 부서 생성 불가');

select tst.as_user('관리자');
insert into tst.ids values ('ledger', public.create_ledger('시심나'));
insert into tst.ids values ('ledger2', public.create_ledger('찬양팀'));
select tst.eq((select count(*) from public.ledgers)::int, 2, '전체 관리자는 모든 부서 조회');

-- 구성원 등록은 실제 앱에서 서버(service role)가 계정 생성과 함께 처리한다
reset role;
insert into public.ledger_members (ledger_id, user_id, role)
select (select v from tst.ids where k = 'ledger'), id, 'treasurer' from public.profiles where name = '회계';
insert into public.ledger_members (ledger_id, user_id, role)
select (select v from tst.ids where k = 'ledger'), id, 'member'
from public.profiles where name in ('선영', '지환', '외부인');
insert into public.ledger_members (ledger_id, user_id, role)
select (select v from tst.ids where k = 'ledger2'), id, 'treasurer' from public.profiles where name = '찬양회계';

set role authenticated;
select tst.as_user('관리자');
select tst.fails(format($q$insert into public.ledger_members (ledger_id, user_id, role)
                 select %L, id, 'admin' from public.profiles where name = '외부인'$q$,
                 (select v from tst.ids where k = 'ledger2')),
                 'ledger_members_no_admin_role', '부서별 admin 역할은 더 이상 쓰지 않음');

select tst.as_user('회계');
select tst.eq((select count(*) from public.ledgers)::int, 1, '회계담당은 자기 부서만 조회');
select tst.eq((select count(*) from public.profiles)::int, 4, '회계담당은 같은 부서 사람만 조회 (다른 부서 회계담당은 안 보임)');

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
-- 부서 분리: 다른 부서 회계담당은 시심나를 못 본다
-- ---------------------------------------------------------------------
select tst.as_user('찬양회계');
select tst.eq((select count(*) from public.ledgers)::int, 1, '다른 부서 회계담당은 자기 부서만 조회');
select tst.eq((select count(*) from public.transactions)::int, 0, '다른 부서 거래 조회 불가');
select tst.eq((select count(*) from public.categories)::int, 0, '다른 부서 항목 조회 불가');
select tst.eq((select count(*) from public.ledger_entries)::int, 0, '다른 부서 장부(누적 잔액) 조회 불가');
select tst.eq((select count(*) from public.ledger_members)::int, 1, '다른 부서 구성원 조회 불가');
select tst.eq((select count(*) from public.audit_log where ledger_id = (select v from tst.ids where k = 'ledger'))::int,
              0, '다른 부서 변경 이력 조회 불가');
select tst.fails(format($q$insert into public.categories (ledger_id, name) values (%L, '침입')$q$,
                 (select v from tst.ids where k = 'ledger')),
                 'row-level security', '다른 부서에 항목 추가 불가');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
                 values (%L, 'expense', 'out', %L, 1000, '침입', '2026-01-01', 'completed')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '항목이 이 장부에 속하지 않습니다', '다른 부서 항목으로 거래 입력 불가');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, amount, description, occurred_on, status)
                 values (%L, 'transfer', 'out', 1000, '침입', '2026-01-01', 'completed')$q$,
                 (select v from tst.ids where k = 'ledger')),
                 '회계 담당자만', '다른 부서에 거래 입력 불가 (그 부서 회계담당이 아님)');
update public.transactions set amount = 1 where ledger_id = (select v from tst.ids where k = 'ledger');
select tst.fails(format($q$insert into public.ledger_members (ledger_id, user_id, role)
                 select %L, auth.uid(), 'treasurer'$q$, (select v from tst.ids where k = 'ledger')),
                 'row-level security', '다른 부서 회계담당으로 스스로 등록 불가');

-- ---------------------------------------------------------------------
-- 전체 관리자: 모든 부서를 보고 수정
-- ---------------------------------------------------------------------
select tst.as_user('관리자');
select tst.eq((select count(*) from public.transactions)::int, 7, '전체 관리자는 다른 부서 거래 전체 조회');
select tst.eq((select count(*) from public.transactions where amount = 1)::int, 0, '다른 부서 회계담당의 수정 시도는 반영 안 됨');
update public.transactions set memo = '관리자 확인' where description = '1분기 4CM 예산';
select tst.eq((select memo from public.transactions where description = '1분기 4CM 예산'),
              '관리자 확인', '전체 관리자는 부서 소속이 아니어도 거래 수정');
select tst.eq((select count(*) from public.ledger_entries)::int > 0, true, '전체 관리자는 장부(누적 잔액) 조회');

-- 전체 관리자 여러 명
insert into public.super_admins (user_id) select id from public.profiles where name = '찬양회계';
select tst.as_user('찬양회계');
select tst.eq((select count(*) from public.ledgers)::int, 2, '추가된 전체 관리자도 모든 부서 조회');
delete from public.super_admins where user_id = auth.uid();
select tst.as_user('관리자');
select tst.fails($q$delete from public.super_admins$q$, '최소 한 명', '마지막 전체 관리자는 해제 불가');

-- ---------------------------------------------------------------------
-- 회계담당의 구성원 관리
-- ---------------------------------------------------------------------
select tst.as_user('회계');
select tst.fails($q$insert into public.super_admins (user_id) select auth.uid()$q$,
                 'row-level security', '회계담당은 스스로 전체 관리자가 될 수 없음');
select tst.fails($q$select public.create_ledger('몰래')$q$, '전체 관리자만', '회계담당은 부서 생성 불가');

-- 같은 부서 사람을 회계담당으로 지정
update public.ledger_members set role = 'treasurer'
where ledger_id = (select v from tst.ids where k = 'ledger')
  and user_id = (select id from public.profiles where name = '외부인');
select tst.eq((select count(*) from public.ledger_members
               where ledger_id = (select v from tst.ids where k = 'ledger') and role = 'treasurer')::int,
              2, '회계담당은 같은 부서 사람을 회계담당으로 지정');

-- 다른 부서 구성원은 건드릴 수 없다
select tst.fails(format($q$insert into public.ledger_members (ledger_id, user_id, role) select %L, auth.uid(), 'member'$q$,
                 (select v from tst.ids where k = 'ledger2')),
                 'row-level security', '다른 부서에 구성원 추가 불가');

-- 새 회계담당(외부인)이 기존 회계담당(회계)을 입력자로 바꿀 수 있다
select tst.as_user('외부인');
update public.ledger_members set role = 'member'
where ledger_id = (select v from tst.ids where k = 'ledger')
  and user_id = (select id from public.profiles where name = '회계');
select tst.eq((select role::text from public.ledger_members
               where ledger_id = (select v from tst.ids where k = 'ledger')
                 and user_id = (select id from public.profiles where name = '회계')),
              'member', '회계담당은 다른 회계담당 해제');
select tst.fails(format($q$update public.ledger_members set role = 'member' where ledger_id = %L and user_id = auth.uid()$q$,
                 (select v from tst.ids where k = 'ledger')),
                 '마지막 회계담당', '부서의 마지막 회계담당은 해제 불가');
select tst.fails(format($q$delete from public.ledger_members where ledger_id = %L and user_id = auth.uid()$q$,
                 (select v from tst.ids where k = 'ledger')),
                 '마지막 회계담당', '마지막 회계담당은 부서에서 빠질 수도 없음');

-- 입력자는 자기 역할을 올릴 수 없다
select tst.as_user('회계');
update public.ledger_members set role = 'treasurer'
where ledger_id = (select v from tst.ids where k = 'ledger') and user_id = auth.uid();
select tst.eq((select role::text from public.ledger_members
               where ledger_id = (select v from tst.ids where k = 'ledger') and user_id = auth.uid()),
              'member', '입력자는 스스로 회계담당이 될 수 없음');

-- 원래대로: 회계 = 회계담당, 외부인 = 입력자
select tst.as_user('외부인');
update public.ledger_members set role = 'treasurer'
where ledger_id = (select v from tst.ids where k = 'ledger')
  and user_id = (select id from public.profiles where name = '회계');
update public.ledger_members set role = 'member'
where ledger_id = (select v from tst.ids where k = 'ledger') and user_id = auth.uid();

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
              '본인·회계담당만 이름 변경');

-- ---------------------------------------------------------------------
-- 통장 잔고 확인: 잔액을 줄이는 처리는 잔고가 있을 때만
-- ---------------------------------------------------------------------
select tst.as_user('회계');
select tst.eq((select running_balance from public.ledger_entries
               where ledger_id = (select v from tst.ids where k = 'ledger')
               order by posted_on desc, created_at desc limit 1),
              96000::bigint, '잔고 확인 전 장부 잔액 96,000');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
                 values (%L, 'expense', 'out', %L, 100000, '잔고 초과 지출', '2026-03-01', 'completed')$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '통장 잔액이 부족', '회계담당 직접 지출도 잔고를 넘으면 불가');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 96000, '잔고 딱 맞는 지출', '2026-03-01', 'completed');
select tst.eq((select count(*) from public.transactions where description = '잔고 딱 맞는 지출')::int, 1, '잔고 0원까지는 지출 가능');
update public.transactions set deleted_at = now() where description = '잔고 딱 맞는 지출';
select tst.eq((select deleted_at is not null from public.transactions where description = '잔고 딱 맞는 지출'), true, '지출 삭제(잔액 증가)는 항상 가능');

-- 예산이 없는 항목(4CM 예산을 다 씀)에도 청구는 자유롭게
select tst.as_user('염선영');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm4_id', 90000, '예산 없는 청구', '2026-03-02');
select tst.eq((select status::text from public.transactions where description = '예산 없는 청구'), 'pending', '예산이 없어도 청구 가능');

select tst.as_user('회계');
update public.transactions set status = 'approved' where description = '예산 없는 청구';
select tst.eq((select status::text from public.transactions where description = '예산 없는 청구'), 'approved', '승인은 잔고와 무관');
-- 통장(96,000)에 다른 항목 돈이 있으므로 4CM 예산이 없어도 이체 가능 → 4CM 선지급
update public.transactions set status = 'completed', posted_on = '2026-03-03' where description = '예산 없는 청구';
select tst.eq((select status::text from public.transactions where description = '예산 없는 청구'), 'completed', '항목 예산이 없어도 통장 잔고가 있으면 이체 처리');

select tst.as_user('염선영');
select tst.eq((select remaining from public.my_claim_categories((select v from tst.ids where k = 'ledger'))),
              (75000 - 10000 - 28000 - 90000)::bigint, '선지급한 항목은 남은 예산이 마이너스');
select tst.as_user('회계');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 6000, '잔고 0으로', '2026-03-04', 'completed');
-- 이체를 되돌리면(완료 → 승인) 90,000원이 통장으로 돌아오므로, 다른 지출로 다시 잔고를 0원으로 만든다
update public.transactions set status = 'approved' where description = '예산 없는 청구';
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 90000, '잔고 다시 0으로', '2026-03-04', 'completed');
-- 잔고 0원: 이제 이체·입금 삭제·지출 증액 모두 막힌다
select tst.fails($q$update public.transactions set status = 'completed', posted_on = '2026-03-05' where description = '예산 없는 청구'$q$,
                 '통장 잔액이 부족', '잔고가 없으면 이체 처리 불가');
select tst.fails($q$update public.transactions set deleted_at = now() where description = '1분기 5CM 예산'$q$,
                 '통장 잔액이 부족', '입금 기록 삭제로 잔고가 마이너스가 되면 불가');
select tst.fails($q$update public.transactions set amount = 7000 where description = '잔고 0으로'$q$,
                 '통장 잔액이 부족', '지출 금액을 늘려 잔고가 마이너스가 되면 불가');

-- 관리 작업(기존 데이터 옮기기)은 예외: service role 요청에는 로그인 사용자가 없다
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status, posted_on, created_by)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm5_id', 500000, '옮겨 온 과거 지출', '2025-12-01', 'completed', '2025-12-01',
        (select id from public.profiles where name = '회계'));
set role authenticated;
select tst.as_user('회계');
select tst.eq((select count(*) from public.transactions where description = '옮겨 온 과거 지출')::int, 1, '관리 작업은 잔고 확인 예외');

-- ---------------------------------------------------------------------
-- 청구(2-4): 돈 받을 사람, 사용일, 영수증
-- ---------------------------------------------------------------------
set role authenticated;
select tst.as_user('염선영');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, payee_id)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm4_id', 12000, '영수증 청구', current_date,
        (select id from public.profiles where name = '회계'))
returning id \gset rc_
select tst.eq((select payee_id from public.transactions where id = :'rc_id'), auth.uid(),
              '입력자 청구의 돈 받을 사람은 항상 본인');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on)
                 values (%L, 'expense', 'out', %L, 1000, '미래', current_date + 3)$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id'),
                 '오늘 이후로', '사용일은 미래로 정할 수 없음');

-- 영수증: 승인 전 본인 청구에 추가, 증빙번호 자동
insert into public.receipts (transaction_id, storage_path, file_name, content_type, size_bytes)
values (:'rc_id', (select v from tst.ids where k = 'ledger') || '/' || :'rc_id' || '/a.jpg', 'a.jpg', 'image/jpeg', 1000);
insert into public.receipts (transaction_id, storage_path, file_name, content_type, size_bytes)
values (:'rc_id', (select v from tst.ids where k = 'ledger') || '/' || :'rc_id' || '/b.jpg', 'b.jpg', 'image/jpeg', 1000);
select tst.eq((select array_agg(receipt_no order by receipt_no) from public.receipts where transaction_id = :'rc_id'),
              array[1, 2], '증빙번호 자동 부여 (1, 2)');
select tst.eq((select uploaded_by from public.receipts where file_name = 'a.jpg'), auth.uid(), '올린 사람 자동 기록');
select tst.fails(format($q$insert into public.receipts (transaction_id, storage_path) values (%L, 'wrong/path/x.jpg')$q$, :'rc_id'),
                 '경로가 거래와 맞지', '다른 거래 폴더 경로는 불가');
delete from public.receipts where file_name = 'b.jpg';
select tst.eq((select count(*) from public.receipts where transaction_id = :'rc_id')::int, 1, '승인 전에는 본인이 영수증 삭제 가능');

-- 다른 입력자는 남의 청구 영수증을 못 본다
select tst.as_user('외부인');
select tst.eq((select count(*) from public.receipts)::int, 0, '다른 입력자는 영수증 조회 불가');
select tst.fails(format($q$insert into public.receipts (transaction_id, storage_path) values (%L, %L)$q$,
                 :'rc_id', (select v from tst.ids where k = 'ledger') || '/' || :'rc_id' || '/c.jpg'),
                 'row-level security', '남의 청구에 영수증 추가 불가');

-- 회계담당: 영수증 조회, 대리 청구, 승인 후 보충
select tst.as_user('회계');
select tst.eq((select count(*) from public.receipts where transaction_id = :'rc_id')::int, 1, '회계담당은 영수증 조회');
insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, status, payee_id)
values ((select v from tst.ids where k = 'ledger'), 'expense', 'out', :'cm4_id', 5000, '대리 청구', current_date, 'pending',
        (select id from public.profiles where name = '염선영'))
returning id \gset proxy_
select tst.eq((select created_by from public.transactions where id = :'proxy_id'), auth.uid(), '대리 청구: 입력한 사람은 회계담당');
select tst.fails(format($q$insert into public.transactions (ledger_id, kind, direction, category_id, amount, description, occurred_on, payee_id)
                 values (%L, 'expense', 'out', %L, 1000, '외부인에게', current_date, %L)$q$,
                 (select v from tst.ids where k = 'ledger'), :'cm4_id', tst.uid('찬양회계')),
                 '이 부서 구성원', '돈 받을 사람은 같은 부서 구성원만');
update public.transactions set status = 'approved' where id = :'rc_id';
insert into public.receipts (transaction_id, storage_path, file_name)
values (:'rc_id', (select v from tst.ids where k = 'ledger') || '/' || :'rc_id' || '/late.jpg', 'late.jpg');
select tst.eq((select count(*) from public.receipts where transaction_id = :'rc_id')::int, 2, '승인 후에도 회계담당은 영수증 보충 가능');
delete from public.receipts where transaction_id = :'rc_id' and file_name = 'late.jpg';
select tst.eq((select count(*) from public.receipts where transaction_id = :'rc_id')::int, 1, '승인 후에도 회계담당은 영수증 삭제 가능');

select tst.as_user('염선영');
select tst.eq((select count(*) from public.transactions where id = :'proxy_id')::int, 1, '돈 받을 사람은 대리 청구를 볼 수 있음');
select tst.fails(format($q$insert into public.receipts (transaction_id, storage_path) values (%L, %L)$q$,
                 :'rc_id', (select v from tst.ids where k = 'ledger') || '/' || :'rc_id' || '/d.jpg'),
                 'row-level security', '승인 후 청구자는 영수증 추가 불가');
delete from public.receipts where transaction_id = :'rc_id';
select tst.eq((select count(*) from public.receipts where transaction_id = :'rc_id')::int, 0, '승인 후에도 청구자는 본인 영수증 삭제 가능');

reset role;
set role anon;
select tst.eq(public.resolve_login_email(' 염선영 '), 'u2@login.local', '이름으로 로그인 이메일 찾기 (anon)');
select tst.fails($q$insert into auth.users (email) values ('a@b')$q$, 'permission denied', 'anon 은 계정 생성 불가');
reset role;
\echo 'ALL TESTS PASSED'
