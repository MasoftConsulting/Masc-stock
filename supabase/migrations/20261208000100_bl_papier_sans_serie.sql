-- =============================================================================
-- 1. Abandon du suivi obligatoire par numéro de série
-- 2. BL : date de livraison choisie et n° du BL papier
--
-- 1. Les imprimantes se gèrent par quantité, comme les consommables. On retire
--    les garde-fous de 20261208000000_machines_serie.sql (triggers) et on remet
--    produits.suivi_serie à false. Les tables / colonnes de ce suivi restent
--    en place (données éventuelles conservées) et les fonctions BL ci-dessous
--    savent toujours traiter une ligne liée à une machine : un BL déjà créé
--    avec un n° de série s'archive / se restaure normalement.
--
-- 2. creer_bl_complet / modifier_bl_complet reçoivent p_date_livraison (date
--    de la livraison réelle, jamais dans le futur) et p_numero_papier (n° du BL
--    rempli à la main). La sortie de stock prend la date de livraison.
--    Les anciennes signatures sont supprimées pour éviter toute ambiguïté
--    d'appel ; les nouveaux paramètres ont une valeur par défaut, un appel avec
--    les anciens paramètres fonctionne donc toujours.
--
-- Aucun objet du schéma ficheinter n'est modifié.
-- =============================================================================

begin;

-- ── 1. Suivi par numéro de série désactivé ──────────────────────────────────

drop trigger if exists mouvements_verifier_machine on stock.mouvements;
drop trigger if exists produits_bascule_suivi_serie on stock.produits;

update stock.produits set suivi_serie = false where suivi_serie;

-- ── 2. N° du BL papier ──────────────────────────────────────────────────────

alter table stock.bons_livraison
  add column if not exists numero_papier text;

comment on column stock.bons_livraison.numero_papier is
  'N° du bon de livraison rempli à la main (rattrapage d''une livraison déjà faite).';

-- ── Fonctions BL ────────────────────────────────────────────────────────────

drop function if exists stock.creer_bl_complet(uuid, text, text, text, text, jsonb);
drop function if exists stock.modifier_bl_complet(uuid, uuid, text, text, text, text, jsonb);

create function stock.creer_bl_complet(
  p_client_id uuid,
  p_contact_noms text,
  p_contact_details text,
  p_emis_par text,
  p_signature text,
  p_lignes jsonb,
  p_date_livraison date default null,
  p_numero_papier text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bl_id uuid;
  v_ligne record;
  v_date  date := coalesce(p_date_livraison, current_date);
begin
  if v_date > current_date then
    raise exception 'La date de livraison ne peut pas être dans le futur.' using errcode = '22023';
  end if;

  insert into stock.bons_livraison (
    client_id, contact_noms, contact_details, emis_par, signature_client,
    date_livraison, numero_papier
  )
  values (
    p_client_id, p_contact_noms, p_contact_details, p_emis_par, p_signature,
    v_date, nullif(btrim(p_numero_papier), '')
  )
  returning id into v_bl_id;

  for v_ligne in
    select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer, machine_id uuid)
  loop
    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite, machine_id)
    values (v_bl_id, v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL', v_date, v_bl_id);

    if v_ligne.machine_id is not null then
      perform stock.livrer_machine(v_ligne.machine_id, v_ligne.produit_id, v_bl_id,
                                   p_client_id, v_date, p_contact_details);
    end if;
  end loop;

  return v_bl_id;
end;
$$;

create function stock.modifier_bl_complet(
  p_bl_id uuid,
  p_client_id uuid,
  p_contact_noms text,
  p_contact_details text,
  p_emis_par text,
  p_signature text,
  p_lignes jsonb,
  p_date_livraison date default null,
  p_numero_papier text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ligne record;
  v_machine uuid;
  v_nouvelles uuid[];
  v_date date;
begin
  select coalesce(p_date_livraison, date_livraison) into v_date
  from stock.bons_livraison where id = p_bl_id;

  if v_date > current_date then
    raise exception 'La date de livraison ne peut pas être dans le futur.' using errcode = '22023';
  end if;

  select coalesce(array_agg(x.machine_id) filter (where x.machine_id is not null), '{}')
  into v_nouvelles
  from jsonb_to_recordset(p_lignes) as x(machine_id uuid);

  -- 1. En-tête du BL
  update stock.bons_livraison
  set client_id = p_client_id,
      contact_noms = p_contact_noms,
      contact_details = p_contact_details,
      emis_par = p_emis_par,
      signature_client = p_signature,
      date_livraison = v_date,
      numero_papier = nullif(btrim(p_numero_papier), ''),
      updated_at = now()
  where id = p_bl_id;

  -- 2. Machines (BL créés avec un n° de série) retirées du BL : retour en stock
  for v_machine in
    select machine_id from stock.bons_livraison_lignes
    where bl_id = p_bl_id and machine_id is not null and not (machine_id = any(v_nouvelles))
  loop
    perform stock.reprendre_machine(v_machine);
  end loop;

  update stock.machines set client_id = p_client_id
  where bl_id = p_bl_id and id = any(v_nouvelles);

  -- 3. Anciens mouvements et lignes (le stock est remis)
  delete from stock.mouvements where bl_id = p_bl_id;
  delete from stock.bons_livraison_lignes where bl_id = p_bl_id;

  -- 4. Nouvelles lignes et mouvements, datés de la livraison
  for v_ligne in
    select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer, machine_id uuid)
  loop
    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite, machine_id)
    values (p_bl_id, v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL (modifiée)', v_date, p_bl_id);

    if v_ligne.machine_id is not null and not exists (
      select 1 from stock.machines where id = v_ligne.machine_id and bl_id = p_bl_id
    ) then
      perform stock.livrer_machine(v_ligne.machine_id, v_ligne.produit_id, p_bl_id,
                                   p_client_id, v_date, p_contact_details);
    end if;
  end loop;
end;
$$;

revoke execute on function stock.creer_bl_complet(uuid, text, text, text, text, jsonb, date, text)
  from public, anon, authenticated;
revoke execute on function stock.modifier_bl_complet(uuid, uuid, text, text, text, text, jsonb, date, text)
  from public, anon, authenticated;
grant execute on function stock.creer_bl_complet(uuid, text, text, text, text, jsonb, date, text)
  to service_role;
grant execute on function stock.modifier_bl_complet(uuid, uuid, text, text, text, text, jsonb, date, text)
  to service_role;

commit;

notify pgrst, 'reload schema';
