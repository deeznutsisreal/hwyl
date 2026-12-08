-- =====================================================================
-- Migration 0009: Business logo storage
-- Run NINTH (Phase 2).
--
-- A storage bucket for your café logo. Logos are public images (like a
-- logo on a website), but only owners/managers of the business can
-- upload, replace or delete them. Files are stored as
--   <business_id>/logo-<timestamp>.<ext>
-- Safe to run more than once.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 2097152,
        array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "branding: members read" on storage.objects;
drop policy if exists "branding: managers upload" on storage.objects;
drop policy if exists "branding: managers update" on storage.objects;
drop policy if exists "branding: managers delete" on storage.objects;

create policy "branding: members read" on storage.objects for select to authenticated
  using (bucket_id = 'branding' and public.is_business_member(public.try_uuid((storage.foldername(name))[1])));
create policy "branding: managers upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
create policy "branding: managers update" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
create policy "branding: managers delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
