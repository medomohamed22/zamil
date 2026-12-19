-- Generated documents (PDF, Word, Excel, PowerPoint, CSV, text) are kept 30 days too.
alter table public.media drop constraint if exists media_kind_check;
alter table public.media add constraint media_kind_check check (kind in ('image', 'video', 'file'));
update storage.buckets
  set allowed_mime_types = array[
    'image/webp', 'image/png', 'image/jpeg', 'video/mp4',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/csv', 'text/plain', 'text/markdown'
  ]
  where id = 'zamil-media';
