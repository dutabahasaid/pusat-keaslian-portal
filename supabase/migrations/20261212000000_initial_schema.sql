create extension if not exists pgcrypto;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  document_number text not null unique,
  title text not null,
  recipient text not null,
  organization text not null check (organization in ('Aksara Global Academy', 'Duta Bahasa Cilik')),
  issue_date date not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  storage_path text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  username text not null unique,
  status text not null check (status in ('active', 'not_passed')),
  full_name text not null,
  class_name text not null,
  birth_details text not null,
  nisn text not null,
  school text not null,
  guardian_name text not null,
  parent_occupation text not null,
  parent_phone text not null,
  talent_score numeric(5,2) not null check (talent_score between 0 and 100),
  interview_score numeric(5,2) not null check (interview_score between 0 and 100),
  consent boolean not null default false check (consent),
  registration_pdf_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = (select auth.uid())
  );
$$;

alter table public.admin_users enable row level security;
alter table public.documents enable row level security;
alter table public.participants enable row level security;
alter table public.app_settings enable row level security;

create policy "Admins can read administrator membership"
  on public.admin_users for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "Anyone can verify document metadata"
  on public.documents for select to anon, authenticated
  using (true);

create policy "Administrators can insert documents"
  on public.documents for insert to authenticated
  with check ((select public.is_admin()) and created_by = (select auth.uid()));

create policy "Administrators can update documents"
  on public.documents for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Administrators can read all participants"
  on public.participants for select to authenticated
  using ((select public.is_admin()) or user_id = (select auth.uid()));

create policy "Administrators can insert participants"
  on public.participants for insert to authenticated
  with check ((select public.is_admin()));

create policy "Administrators can update participants"
  on public.participants for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Public can read the WhatsApp setting"
  on public.app_settings for select to anon, authenticated
  using (key = 'whatsapp_number');

create policy "Administrators can manage settings"
  on public.app_settings for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('documents', 'documents', false, 20971520, array['application/pdf']),
  ('participant-forms', 'participant-forms', false, 20971520, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = array['application/pdf'];

create policy "Administrators can upload official documents"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (select public.is_admin()));

create policy "Administrators can update official document files"
  on storage.objects for update to authenticated
  using (bucket_id = 'documents' and (select public.is_admin()))
  with check (bucket_id = 'documents' and (select public.is_admin()));

create policy "Public can read files for active registered documents"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1 from public.documents d
      where d.storage_path = name and d.status = 'active'
    )
  );

create policy "Administrators can upload participant forms"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'participant-forms' and (select public.is_admin()));

create policy "Administrators can update participant forms"
  on storage.objects for update to authenticated
  using (bucket_id = 'participant-forms' and (select public.is_admin()))
  with check (bucket_id = 'participant-forms' and (select public.is_admin()));

create policy "Participants can read their own registration form"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'participant-forms'
    and exists (
      select 1 from public.participants p
      where p.user_id = (select auth.uid())
        and p.id::text = (storage.foldername(name))[1]
        and p.status = 'active'
    )
  );

grant usage on schema public to anon, authenticated;
grant select on public.documents to anon, authenticated;
grant insert, update on public.documents to authenticated;
grant select on public.admin_users to authenticated;
grant select on public.participants to authenticated;
grant insert, update on public.participants to authenticated;
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;
