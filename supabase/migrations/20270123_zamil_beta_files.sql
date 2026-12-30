-- Test edition: design files made in the workshop (svg, zip, ai, eps…) may be stored too.
update storage.buckets set allowed_mime_types = array(select distinct x from unnest(allowed_mime_types || array['image/svg+xml', 'application/zip', 'application/octet-stream']) x) where id = 'zamil-beta-media';
