-- Test edition: photoshop files are large (the project's own limit is 50 MB a file).
update storage.buckets set file_size_limit = 51380224 where id in ('zamil-beta-media', 'zamil-beta-uploads');
