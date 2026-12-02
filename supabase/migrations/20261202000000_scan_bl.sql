-- =============================================================================
-- Scan du BL signé
--
-- Une fois le BL imprimé et signé, on joint son scan. À partir de là, le BL
-- n'est plus réimprimable ni modifiable depuis l'application : le scan fait
-- foi. Les fichiers vivent dans un bucket Storage privé, lus uniquement par
-- le serveur (clé service_role).
-- =============================================================================

alter table stock.bons_livraison
  add column if not exists scan_chemin   text,
  add column if not exists scan_nom      text,
  add column if not exists scan_type     text,
  add column if not exists scan_joint_le timestamptz;

comment on column stock.bons_livraison.scan_chemin is
  'Chemin du scan du BL signé dans le bucket bl-scans. Renseigné = BL verrouillé (plus d''impression ni de modification).';

-- Bucket privé : aucune policy pour anon/authenticated, seul service_role y accède.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bl-scans',
  'bl-scans',
  false,
  8388608, -- 8 Mo
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
