-- زاد المعلم — Supabase schema (all objects prefixed zad_)
-- Safe to run more than once.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.zad_teachers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  pass_hash text not null,
  school text,
  phone text,
  is_admin boolean not null default false,
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen timestamptz
);
create table if not exists public.zad_sessions (
  token uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.zad_teachers(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.zad_subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort int not null default 100,
  created_by uuid references public.zad_teachers(id),
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.zad_books (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.zad_subjects(id),
  name text not null,
  author text,
  sort int not null default 100,
  created_by uuid references public.zad_teachers(id),
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.zad_exams (
  id uuid primary key,
  teacher_id uuid not null references public.zad_teachers(id),
  subject_id uuid references public.zad_subjects(id),
  book_id uuid references public.zad_books(id),
  level text, title text, teacher_names text, exam_date text, duration text,
  total_marks numeric, scope text, school text,
  file_path text, file_name text, file_type text, file_size int,
  is_public boolean not null default true,
  hidden boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.zad_questions (
  id uuid primary key,
  teacher_id uuid not null references public.zad_teachers(id),
  subject_id uuid references public.zad_subjects(id),
  book_id uuid references public.zad_books(id),
  exam_id uuid references public.zad_exams(id),
  level text, lesson text, qtype text,
  stem_html text, body_html text not null, answer_html text,
  marks numeric, difficulty smallint default 2,
  group_label text, sort int default 0,
  fingerprint text,
  is_public boolean not null default true,
  hidden boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.zad_texts (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.zad_tickets (
  ticket uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.zad_teachers(id) on delete cascade,
  created_at timestamptz not null default now(),
  used boolean not null default false
);
create table if not exists public.zad_reports (
  id uuid primary key default gen_random_uuid(),
  question_id uuid references public.zad_questions(id),
  exam_id uuid references public.zad_exams(id),
  teacher_id uuid references public.zad_teachers(id),
  note text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists zad_q_upd on public.zad_questions(updated_at);
create index if not exists zad_e_upd on public.zad_exams(updated_at);
create index if not exists zad_q_fp on public.zad_questions(fingerprint);

alter table public.zad_teachers enable row level security;
alter table public.zad_sessions enable row level security;
alter table public.zad_subjects enable row level security;
alter table public.zad_books enable row level security;
alter table public.zad_exams enable row level security;
alter table public.zad_questions enable row level security;
alter table public.zad_texts enable row level security;
alter table public.zad_tickets enable row level security;
alter table public.zad_reports enable row level security;

insert into public.zad_subjects(name, sort)
select n, s from (values ('فقه',1),('توحيد',2),('نحو',3),('صرف',4),('أدب',5),('تعبير',6),('بلاغة',7),('تجويد',8),('تفسير',9),('حديث',10),('سيرة',11),('إملاء',12)) v(n,s)
where not exists (select 1 from public.zad_subjects);

-- ===== helpers =====
create or replace function public.zad_tid(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; dis boolean;
begin
  if p_token is null or p_token = '' then raise exception 'not_logged_in'; end if;
  select s.teacher_id, z.disabled into t, dis from zad_sessions s join zad_teachers z on z.id = s.teacher_id where s.token::text = p_token;
  if t is null then raise exception 'not_logged_in'; end if;
  if dis then raise exception 'account_disabled'; end if;
  update zad_teachers set last_seen = now() where id = t and (last_seen is null or last_seen < now() - interval '10 minutes');
  return t;
end $$;

create or replace function public.zad_aid(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token);
begin
  if not exists (select 1 from zad_teachers where id = t and is_admin) then raise exception 'not_admin'; end if;
  return t;
end $$;

create or replace function public.zad_me_json(t uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('id',id,'name',name,'email',email,'school',school,'phone',phone,'is_admin',is_admin) from zad_teachers where id = t;
$$;

revoke all on function public.zad_tid(text), public.zad_aid(text), public.zad_me_json(uuid) from public, anon, authenticated;

-- ===== accounts =====
create or replace function public.zad_signup(p_name text, p_email text, p_password text, p_school text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t zad_teachers; tok uuid; e text := lower(trim(p_email));
begin
  if length(coalesce(trim(p_name),'')) < 2 then raise exception 'bad_name'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if length(coalesce(p_password,'')) < 6 then raise exception 'short_password'; end if;
  if exists (select 1 from zad_teachers where email = e) then raise exception 'email_taken'; end if;
  insert into zad_teachers(name, email, pass_hash, school, is_admin)
  values (trim(p_name), e, crypt(p_password, gen_salt('bf')), nullif(trim(p_school),''), e = 'quraaty@gmail.com')
  returning * into t;
  insert into zad_sessions(teacher_id) values (t.id) returning token into tok;
  return jsonb_build_object('token', tok, 'me', zad_me_json(t.id));
end $$;

create or replace function public.zad_login(p_email text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t zad_teachers; tok uuid;
begin
  select * into t from zad_teachers where email = lower(trim(p_email));
  if t.id is null or t.pass_hash <> crypt(p_password, t.pass_hash) then raise exception 'bad_login'; end if;
  if t.disabled then raise exception 'account_disabled'; end if;
  insert into zad_sessions(teacher_id) values (t.id) returning token into tok;
  return jsonb_build_object('token', tok, 'me', zad_me_json(t.id));
end $$;

create or replace function public.zad_logout(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from zad_sessions where token::text = p_token;
$$;

create or replace function public.zad_update_me(p_token text, p_name text, p_school text, p_phone text, p_old_password text default null, p_new_password text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t uuid := zad_tid(p_token); h text;
begin
  update zad_teachers set name = coalesce(nullif(trim(p_name),''), name), school = nullif(trim(p_school),''), phone = nullif(trim(p_phone),'') where id = t;
  if coalesce(p_new_password,'') <> '' then
    select pass_hash into h from zad_teachers where id = t;
    if h <> crypt(coalesce(p_old_password,''), h) then raise exception 'bad_login'; end if;
    if length(p_new_password) < 6 then raise exception 'short_password'; end if;
    update zad_teachers set pass_hash = crypt(p_new_password, gen_salt('bf')) where id = t;
  end if;
  return zad_me_json(t);
end $$;

-- ===== content =====
create or replace function public.zad_add_subject(p_token text, p_name text, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token); r zad_subjects;
begin
  select * into r from zad_subjects where name = trim(p_name) and not deleted;
  if r.id is null then
    insert into zad_subjects(id, name, created_by) values (coalesce(p_id, gen_random_uuid()), trim(p_name), t) returning * into r;
  end if;
  return to_jsonb(r);
end $$;

create or replace function public.zad_add_book(p_token text, p_subject uuid, p_name text, p_author text default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token); r zad_books;
begin
  select * into r from zad_books where subject_id = p_subject and name = trim(p_name) and not deleted;
  if r.id is null then
    insert into zad_books(id, subject_id, name, author, created_by) values (coalesce(p_id, gen_random_uuid()), p_subject, trim(p_name), nullif(trim(p_author),''), t) returning * into r;
  end if;
  return to_jsonb(r);
end $$;

-- one-time upload ticket: the file goes to zad-exams/t/<ticket>/...
create or replace function public.zad_ticket(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token); k uuid;
begin
  if (select count(*) from zad_tickets where teacher_id = t and created_at > now() - interval '1 hour') > 200 then raise exception 'too_many_uploads'; end if;
  insert into zad_tickets(teacher_id) values (t) returning ticket into k;
  return k;
end $$;

create or replace function public.zad_ticket_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from zad_tickets
    where split_part(p_name, '/', 1) = 't'
      and ticket::text = split_part(p_name, '/', 2)
      and not used and created_at > now() - interval '2 hours'
  );
$$;

create or replace function public.zad_save(p_token text, p_exam jsonb, p_questions jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token); q jsonb; n int := 0;
begin
  if p_exam is not null and p_exam ? 'id' then
    insert into zad_exams(id, teacher_id, subject_id, book_id, level, title, teacher_names, exam_date, duration, total_marks, scope, school, file_path, file_name, file_type, file_size, is_public)
    values ((p_exam->>'id')::uuid, t, (p_exam->>'subject_id')::uuid, nullif(p_exam->>'book_id','')::uuid, p_exam->>'level', p_exam->>'title', p_exam->>'teacher_names', p_exam->>'exam_date', p_exam->>'duration', nullif(p_exam->>'total_marks','')::numeric, p_exam->>'scope', p_exam->>'school', p_exam->>'file_path', p_exam->>'file_name', p_exam->>'file_type', nullif(p_exam->>'file_size','')::int, coalesce((p_exam->>'is_public')::boolean, true))
    on conflict (id) do nothing;
    if p_exam->>'file_path' like 't/%' then
      update zad_tickets set used = true where ticket::text = split_part(p_exam->>'file_path','/',2) and teacher_id = t;
    end if;
  end if;
  for q in select * from jsonb_array_elements(coalesce(p_questions,'[]'::jsonb)) loop
    insert into zad_questions(id, teacher_id, subject_id, book_id, exam_id, level, lesson, qtype, stem_html, body_html, answer_html, marks, difficulty, group_label, sort, fingerprint, is_public)
    values ((q->>'id')::uuid, t, (q->>'subject_id')::uuid, nullif(q->>'book_id','')::uuid, nullif(q->>'exam_id','')::uuid, q->>'level', q->>'lesson', q->>'qtype', q->>'stem_html', q->>'body_html', q->>'answer_html', nullif(q->>'marks','')::numeric, coalesce(nullif(q->>'difficulty','')::smallint, 2), q->>'group_label', coalesce(nullif(q->>'sort','')::int, 0), q->>'fingerprint', coalesce((q->>'is_public')::boolean, true))
    on conflict (id) do nothing;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- owner edit (admin may edit anything)
create or replace function public.zad_update(p_token text, p_kind text, p_row jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token); rid uuid := (p_row->>'id')::uuid; adm boolean;
begin
  select is_admin into adm from zad_teachers where id = t;
  if p_kind = 'question' then
    update zad_questions set
      subject_id = coalesce((p_row->>'subject_id')::uuid, subject_id),
      book_id = case when p_row ? 'book_id' then nullif(p_row->>'book_id','')::uuid else book_id end,
      level = case when p_row ? 'level' then p_row->>'level' else level end,
      lesson = case when p_row ? 'lesson' then p_row->>'lesson' else lesson end,
      qtype = case when p_row ? 'qtype' then p_row->>'qtype' else qtype end,
      stem_html = case when p_row ? 'stem_html' then p_row->>'stem_html' else stem_html end,
      body_html = coalesce(p_row->>'body_html', body_html),
      answer_html = case when p_row ? 'answer_html' then p_row->>'answer_html' else answer_html end,
      marks = case when p_row ? 'marks' then nullif(p_row->>'marks','')::numeric else marks end,
      difficulty = coalesce(nullif(p_row->>'difficulty','')::smallint, difficulty),
      is_public = coalesce((p_row->>'is_public')::boolean, is_public),
      hidden = case when adm then coalesce((p_row->>'hidden')::boolean, hidden) else hidden end,
      deleted = coalesce((p_row->>'deleted')::boolean, deleted),
      updated_at = now()
    where id = rid and (teacher_id = t or adm);
  elsif p_kind = 'exam' then
    update zad_exams set
      subject_id = coalesce((p_row->>'subject_id')::uuid, subject_id),
      book_id = case when p_row ? 'book_id' then nullif(p_row->>'book_id','')::uuid else book_id end,
      level = case when p_row ? 'level' then p_row->>'level' else level end,
      title = case when p_row ? 'title' then p_row->>'title' else title end,
      scope = case when p_row ? 'scope' then p_row->>'scope' else scope end,
      is_public = coalesce((p_row->>'is_public')::boolean, is_public),
      hidden = case when adm then coalesce((p_row->>'hidden')::boolean, hidden) else hidden end,
      deleted = coalesce((p_row->>'deleted')::boolean, deleted),
      updated_at = now()
    where id = rid and (teacher_id = t or adm);
  elsif p_kind in ('subject','book') and adm then
    if p_kind = 'subject' then
      update zad_subjects set name = coalesce(nullif(trim(p_row->>'name'),''), name), sort = coalesce(nullif(p_row->>'sort','')::int, sort),
        deleted = coalesce((p_row->>'deleted')::boolean, deleted), updated_at = now() where id = rid;
    else
      update zad_books set name = coalesce(nullif(trim(p_row->>'name'),''), name), author = case when p_row ? 'author' then p_row->>'author' else author end,
        subject_id = coalesce((p_row->>'subject_id')::uuid, subject_id), sort = coalesce(nullif(p_row->>'sort','')::int, sort),
        deleted = coalesce((p_row->>'deleted')::boolean, deleted), updated_at = now() where id = rid;
    end if;
  else
    raise exception 'not_allowed';
  end if;
  if not found then raise exception 'not_owner'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zad_report(p_token text, p_question uuid, p_exam uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := zad_tid(p_token);
begin
  insert into zad_reports(question_id, exam_id, teacher_id, note) values (p_question, p_exam, t, left(p_note, 1000));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zad_pull(p_token text default null, p_since timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid; adm boolean := false; since timestamptz := coalesce(p_since, '1970-01-01'::timestamptz);
begin
  if p_token is not null and p_token <> '' then
    select s.teacher_id, z.is_admin into t, adm from zad_sessions s join zad_teachers z on z.id = s.teacher_id where s.token::text = p_token and not z.disabled;
  end if;
  adm := coalesce(adm, false);
  return jsonb_build_object(
    'now', now(),
    'me', case when t is null then null else zad_me_json(t) end,
    'texts', coalesce((select jsonb_object_agg(key, value) from zad_texts), '{}'),
    'subjects', coalesce((select jsonb_agg(to_jsonb(s)) from zad_subjects s where updated_at > since), '[]'),
    'books', coalesce((select jsonb_agg(to_jsonb(b)) from zad_books b where updated_at > since), '[]'),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'school',school)) from zad_teachers), '[]'),
    'exams', coalesce((select jsonb_agg(case when e.deleted or (e.hidden and not adm and e.teacher_id is distinct from t) or (not e.is_public and e.teacher_id is distinct from t and not adm)
         then jsonb_build_object('id', e.id, 'gone', true) else to_jsonb(e) || jsonb_build_object('gone', false) end)
       from zad_exams e where e.updated_at > since and (p_since is not null or not e.deleted)), '[]'),
    'questions', coalesce((select jsonb_agg(case when q.deleted or (q.hidden and not adm and q.teacher_id is distinct from t) or (not q.is_public and q.teacher_id is distinct from t and not adm)
         then jsonb_build_object('id', q.id, 'gone', true) else to_jsonb(q) || jsonb_build_object('gone', false) end)
       from zad_questions q where q.updated_at > since and (p_since is not null or not q.deleted)), '[]')
  );
end $$;

-- ===== admin =====
create or replace function public.zad_admin_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a uuid := zad_aid(p_token);
begin
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'teachers', (select count(*) from zad_teachers),
      'questions', (select count(*) from zad_questions where not deleted),
      'exams', (select count(*) from zad_exams where not deleted),
      'subjects', (select count(*) from zad_subjects where not deleted),
      'books', (select count(*) from zad_books where not deleted),
      'active_week', (select count(*) from zad_teachers where last_seen > now() - interval '7 days'),
      'reports', (select count(*) from zad_reports where not resolved)),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'name',z.name,'email',z.email,'school',z.school,'phone',z.phone,'is_admin',z.is_admin,'disabled',z.disabled,'created_at',z.created_at,'last_seen',z.last_seen,
        'questions',(select count(*) from zad_questions q where q.teacher_id = z.id and not q.deleted),
        'exams',(select count(*) from zad_exams e where e.teacher_id = z.id and not e.deleted)) order by z.created_at desc) from zad_teachers z), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'question_id',r.question_id,'exam_id',r.exam_id,'note',r.note,'created_at',r.created_at,'by',(select name from zad_teachers where id = r.teacher_id)) order by r.created_at desc) from zad_reports r where not r.resolved), '[]')
  );
end $$;

create or replace function public.zad_admin_teacher(p_token text, p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare a uuid := zad_aid(p_token);
begin
  if p_id = a and (coalesce((p_patch->>'disabled')::boolean,false) or (p_patch ? 'is_admin' and not (p_patch->>'is_admin')::boolean)) then raise exception 'cannot_change_self'; end if;
  update zad_teachers set
    disabled = coalesce((p_patch->>'disabled')::boolean, disabled),
    is_admin = coalesce((p_patch->>'is_admin')::boolean, is_admin),
    name = coalesce(nullif(trim(p_patch->>'name'),''), name),
    pass_hash = case when coalesce(p_patch->>'new_password','') <> '' then crypt(p_patch->>'new_password', gen_salt('bf')) else pass_hash end
  where id = p_id;
  if coalesce((p_patch->>'disabled')::boolean,false) or coalesce(p_patch->>'new_password','') <> '' then
    delete from zad_sessions where teacher_id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zad_admin_texts(p_token text, p_texts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a uuid := zad_aid(p_token); k text; v text;
begin
  for k, v in select * from jsonb_each_text(p_texts) loop
    if v is null or v = '' then delete from zad_texts where key = k;
    else insert into zad_texts(key, value) values (k, v) on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zad_admin_resolve(p_token text, p_report uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a uuid := zad_aid(p_token);
begin
  update zad_reports set resolved = true where id = p_report;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function
  public.zad_signup(text,text,text,text), public.zad_login(text,text), public.zad_logout(text),
  public.zad_update_me(text,text,text,text,text,text),
  public.zad_add_subject(text,text,uuid), public.zad_add_book(text,uuid,text,text,uuid),
  public.zad_ticket(text), public.zad_ticket_ok(text),
  public.zad_save(text,jsonb,jsonb), public.zad_update(text,text,jsonb), public.zad_report(text,uuid,uuid,text),
  public.zad_pull(text,timestamptz),
  public.zad_admin_overview(text), public.zad_admin_teacher(text,uuid,jsonb), public.zad_admin_texts(text,jsonb), public.zad_admin_resolve(text,uuid)
to anon, authenticated;

-- ===== storage: exam files =====
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('zad-exams','zad-exams', true, 15728640, array['application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/pdf','application/msword'])
on conflict (id) do nothing;

drop policy if exists "zad exams upload with ticket" on storage.objects;
create policy "zad exams upload with ticket" on storage.objects for insert to anon, authenticated
with check (bucket_id = 'zad-exams' and public.zad_ticket_ok(name));

-- ===== schools and their logos (added later; see migration zad_schools) =====
-- create table public.zad_schools (id uuid pk, name text unique, logo text, deleted bool, updated_by uuid, updated_at timestamptz)
-- function public.zad_school(p_token, p_name, p_logo, p_id, p_new_name, p_deleted); zad_pull also returns 'schools'
