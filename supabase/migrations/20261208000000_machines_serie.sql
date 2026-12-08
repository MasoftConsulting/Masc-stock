-- =============================================================================
-- Machines suivies par numéro de série
--
-- Un produit peut être « suivi par numéro de série » (imprimantes, copieurs).
-- Chaque unité en stock est alors une ligne de stock.machines. Elle entre par
-- `entree_machines` (une entrée de N = N numéros de série), sort uniquement par
-- un BL (une ligne de BL = une machine) et, à la livraison, est ajoutée aux
-- équipements du client (ficheinter.equipements, table de MASC Fiche).
--
-- Impact sur MASC Fiche (schéma ficheinter) : AUCUN changement de structure.
-- Le stock y insère / met à jour / supprime des lignes d'`equipements` avec
-- les colonnes que MASC Fiche utilise déjà (client_id, marque_modele,
-- numero_serie, localisation). Les clés étrangères posées ici vers ficheinter
-- sont toutes en ON DELETE SET NULL : supprimer un équipement ou un client
-- dans MASC Fiche n'est jamais bloqué par le stock.
-- Un équipement n'est supprimé par le stock (archivage / modification d'un BL)
-- que si aucune fiche d'intervention ne le référence.
-- =============================================================================

begin;

-- ── Structure ───────────────────────────────────────────────────────────────

alter table stock.produits
  add column if not exists suivi_serie boolean not null default false;

comment on column stock.produits.suivi_serie is
  'Machine suivie unité par unité (numéro de série) : entrée par entree_machines, sortie uniquement par BL.';

create table if not exists stock.machines (
  id                  uuid primary key default gen_random_uuid(),
  produit_id          uuid not null references stock.produits(id) on delete restrict,
  numero_serie        text not null check (btrim(numero_serie) <> ''),
  statut              text not null default 'en_stock' check (statut in ('en_stock', 'livree')),
  mouvement_entree_id uuid references stock.mouvements(id) on delete set null,
  bl_id               uuid references stock.bons_livraison(id) on delete set null,
  client_id           uuid references ficheinter.clients(id) on delete set null,
  equipement_id       uuid references ficheinter.equipements(id) on delete set null,
  livree_le           date,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create unique index if not exists machines_numero_serie_key
  on stock.machines (upper(btrim(numero_serie)));
create index if not exists machines_produit_statut_idx on stock.machines (produit_id, statut);
create index if not exists machines_bl_idx on stock.machines (bl_id);

drop trigger if exists machines_touch on stock.machines;
create trigger machines_touch before update on stock.machines
  for each row execute function stock.touch_updated_at();

alter table stock.bons_livraison_lignes
  add column if not exists machine_id uuid references stock.machines(id) on delete restrict;

-- ── Garde-fous sur les mouvements des machines ──────────────────────────────
-- Le stock d'une machine doit toujours égaler le nombre de ses unités
-- « en_stock » : pas d'entrée sans numéros de série, pas de sortie hors BL,
-- pas d'ajustement d'inventaire. L'annulation d'une entrée retire ses
-- machines si aucune n'a été livrée.

create or replace function stock.verifier_mouvement_machine()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_suivi boolean;
begin
  select suivi_serie into v_suivi from stock.produits where id = new.produit_id;
  if not coalesce(v_suivi, false) then
    return new;
  end if;

  if new.type = 'entree'
     and coalesce(current_setting('stock.entree_machines', true), '') <> 'on' then
    raise exception 'Machine suivie par numéro de série : saisissez l''entrée avec les numéros de série.'
      using errcode = 'MS010';
  end if;

  if new.type = 'sortie' and new.bl_id is null then
    raise exception 'Une machine ne sort du stock que par un bon de livraison.'
      using errcode = 'MS011';
  end if;

  if new.type = 'ajustement' and new.annulation_de is null then
    raise exception 'Le stock d''une machine suivie par numéro de série ne s''ajuste pas par inventaire.'
      using errcode = 'MS012';
  end if;

  if new.type in ('consommation', 'reprise') then
    raise exception 'Les inventaires client ne concernent pas les machines suivies par numéro de série.'
      using errcode = 'MS013';
  end if;

  -- Annulation d'une entrée de machines : on retire ses unités.
  if new.annulation_de is not null then
    if (select type from stock.mouvements where id = new.annulation_de) <> 'entree' then
      raise exception 'Pour une machine, seule une entrée s''annule. Une livraison se corrige en modifiant ou en archivant le BL.'
        using errcode = 'MS014';
    end if;
    if exists (
      select 1 from stock.machines
      where mouvement_entree_id = new.annulation_de and statut <> 'en_stock'
    ) then
      raise exception 'Annulation impossible : une machine de cette entrée a déjà été livrée.'
        using errcode = 'MS014';
    end if;
    if exists (
      select 1 from stock.bons_livraison_lignes l
      join stock.machines m on m.id = l.machine_id
      where m.mouvement_entree_id = new.annulation_de
    ) then
      raise exception 'Annulation impossible : une machine de cette entrée figure sur un BL (archivé ou non).'
        using errcode = 'MS014';
    end if;
    delete from stock.machines where mouvement_entree_id = new.annulation_de;
  end if;

  return new;
end;
$$;

drop trigger if exists mouvements_verifier_machine on stock.mouvements;
create trigger mouvements_verifier_machine before insert on stock.mouvements
  for each row execute function stock.verifier_mouvement_machine();

-- Basculer le suivi par numéro de série n'est permis qu'à stock nul.
create or replace function stock.verifier_bascule_suivi_serie()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.suivi_serie is distinct from old.suivi_serie
     and stock.stock_produit(new.id) <> 0 then
    raise exception 'Le suivi par numéro de série ne se change que lorsque le stock du produit est à 0.'
      using errcode = 'MS015';
  end if;
  return new;
end;
$$;

drop trigger if exists produits_bascule_suivi_serie on stock.produits;
create trigger produits_bascule_suivi_serie before update of suivi_serie on stock.produits
  for each row execute function stock.verifier_bascule_suivi_serie();

-- ── Entrée de machines ──────────────────────────────────────────────────────

create or replace function stock.entree_machines(
  p_produit_id   uuid,
  p_numeros      text[],
  p_date         date,
  p_fournisseur  text,
  p_note         text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mouvement uuid;
  v_numeros   text[];
  v_doublon   text;
begin
  if not exists (select 1 from stock.produits where id = p_produit_id and suivi_serie) then
    raise exception 'Ce produit n''est pas suivi par numéro de série.' using errcode = '22023';
  end if;

  select array_agg(btrim(n)) into v_numeros
  from unnest(p_numeros) as n
  where btrim(n) <> '';

  if v_numeros is null then
    raise exception 'Saisissez au moins un numéro de série.' using errcode = '22023';
  end if;
  if (select count(distinct upper(x)) from unnest(v_numeros) x) <> array_length(v_numeros, 1) then
    raise exception 'Un même numéro de série est saisi deux fois.' using errcode = '23505';
  end if;

  select m.numero_serie into v_doublon
  from stock.machines m
  where upper(btrim(m.numero_serie)) in (select upper(x) from unnest(v_numeros) x)
  limit 1;
  if v_doublon is not null then
    raise exception 'Le numéro de série % est déjà enregistré.', v_doublon using errcode = '23505';
  end if;

  perform set_config('stock.entree_machines', 'on', true);

  insert into stock.mouvements (produit_id, type, quantite, date_mouvement, fournisseur, note)
  values (p_produit_id, 'entree', array_length(v_numeros, 1), coalesce(p_date, current_date),
          p_fournisseur, p_note)
  returning id into v_mouvement;

  perform set_config('stock.entree_machines', 'off', true);

  insert into stock.machines (produit_id, numero_serie, mouvement_entree_id)
  select p_produit_id, n, v_mouvement from unnest(v_numeros) as n;

  return v_mouvement;
end;
$$;

-- ── Livraison / reprise d'une machine (utilisées par les fonctions BL) ──────

-- Livre une machine à un client et l'ajoute à ses équipements (MASC Fiche).
create or replace function stock.livrer_machine(
  p_machine_id uuid,
  p_produit_id uuid,
  p_bl_id      uuid,
  p_client_id  uuid,
  p_date       date,
  p_localisation text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_machine stock.machines%rowtype;
  v_modele  text;
  v_equipement uuid;
begin
  select * into v_machine from stock.machines where id = p_machine_id for update;
  if not found then
    raise exception 'Machine introuvable.' using errcode = 'P0002';
  end if;
  if v_machine.produit_id <> p_produit_id then
    raise exception 'Le numéro de série % ne correspond pas au produit choisi.', v_machine.numero_serie
      using errcode = '22023';
  end if;
  if v_machine.statut <> 'en_stock' then
    raise exception 'La machine % n''est plus en stock.', v_machine.numero_serie
      using errcode = 'MS016';
  end if;

  select nom into v_modele from stock.produits where id = p_produit_id;

  insert into ficheinter.equipements (client_id, marque_modele, numero_serie, localisation)
  values (p_client_id, v_modele, v_machine.numero_serie, nullif(btrim(p_localisation), ''))
  returning id into v_equipement;

  update stock.machines
  set statut = 'livree',
      bl_id = p_bl_id,
      client_id = p_client_id,
      equipement_id = v_equipement,
      livree_le = coalesce(p_date, current_date)
  where id = p_machine_id;
end;
$$;

-- Remet une machine en stock et retire l'équipement créé à la livraison,
-- sauf si une fiche d'intervention y fait référence (on le laisse alors).
create or replace function stock.reprendre_machine(p_machine_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_equipement uuid;
begin
  select equipement_id into v_equipement from stock.machines where id = p_machine_id for update;

  update stock.machines
  set statut = 'en_stock', bl_id = null, client_id = null,
      equipement_id = null, livree_le = null
  where id = p_machine_id;

  if v_equipement is not null and not exists (
    select 1 from ficheinter.fiches_intervention where equipement_id = v_equipement
  ) then
    delete from ficheinter.equipements where id = v_equipement;
  end if;
end;
$$;

-- ── Fonctions BL : prise en charge des lignes « machine » ───────────────────
-- p_lignes : [{ produit_id, quantite, machine_id? }]. Une ligne machine a
-- quantite = 1. Un produit suivi par numéro de série exige machine_id.

create or replace function stock.verifier_ligne_bl(p_produit_id uuid, p_quantite integer, p_machine_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_suivi boolean;
begin
  select suivi_serie into v_suivi from stock.produits where id = p_produit_id;
  if v_suivi and p_machine_id is null then
    raise exception 'Choisissez le numéro de série de chaque machine livrée.' using errcode = '22023';
  end if;
  if not coalesce(v_suivi, false) and p_machine_id is not null then
    raise exception 'Ce produit n''est pas suivi par numéro de série.' using errcode = '22023';
  end if;
  if p_machine_id is not null and p_quantite <> 1 then
    raise exception 'Une ligne machine a une quantité de 1.' using errcode = '22023';
  end if;
end;
$$;

create or replace function stock.creer_bl_complet(
  p_client_id uuid,
  p_contact_noms text,
  p_contact_details text,
  p_emis_par text,
  p_signature text,
  p_lignes jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bl_id uuid;
  v_ligne record;
begin
  insert into stock.bons_livraison (client_id, contact_noms, contact_details, emis_par, signature_client)
  values (p_client_id, p_contact_noms, p_contact_details, p_emis_par, p_signature)
  returning id into v_bl_id;

  for v_ligne in
    select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer, machine_id uuid)
  loop
    perform stock.verifier_ligne_bl(v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite, machine_id)
    values (v_bl_id, v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL', current_date, v_bl_id);

    if v_ligne.machine_id is not null then
      perform stock.livrer_machine(v_ligne.machine_id, v_ligne.produit_id, v_bl_id,
                                   p_client_id, current_date, p_contact_details);
    end if;
  end loop;

  return v_bl_id;
end;
$$;

create or replace function stock.modifier_bl_complet(
  p_bl_id uuid,
  p_client_id uuid,
  p_contact_noms text,
  p_contact_details text,
  p_emis_par text,
  p_signature text,
  p_lignes jsonb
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
  select date_livraison into v_date from stock.bons_livraison where id = p_bl_id;

  select coalesce(array_agg(x.machine_id) filter (where x.machine_id is not null), '{}')
  into v_nouvelles
  from jsonb_to_recordset(p_lignes) as x(machine_id uuid);

  -- 1. Mise à jour de l'en-tête du BL
  update stock.bons_livraison
  set client_id = p_client_id,
      contact_noms = p_contact_noms,
      contact_details = p_contact_details,
      emis_par = p_emis_par,
      signature_client = p_signature,
      updated_at = now()
  where id = p_bl_id;

  -- 2. Machines retirées du BL : retour en stock.
  for v_machine in
    select machine_id from stock.bons_livraison_lignes
    where bl_id = p_bl_id and machine_id is not null and not (machine_id = any(v_nouvelles))
  loop
    perform stock.reprendre_machine(v_machine);
  end loop;

  -- 3. Machines conservées : suivent le client / la localisation du BL.
  update stock.machines
  set client_id = p_client_id
  where bl_id = p_bl_id and id = any(v_nouvelles);

  update ficheinter.equipements e
  set client_id = p_client_id,
      localisation = coalesce(nullif(btrim(p_contact_details), ''), e.localisation)
  from stock.machines m
  where m.bl_id = p_bl_id and m.id = any(v_nouvelles) and e.id = m.equipement_id;

  -- 4. Anciens mouvements et lignes (le stock est remis)
  delete from stock.mouvements where bl_id = p_bl_id;
  delete from stock.bons_livraison_lignes where bl_id = p_bl_id;

  -- 5. Nouvelles lignes, mouvements et machines ajoutées
  for v_ligne in
    select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer, machine_id uuid)
  loop
    perform stock.verifier_ligne_bl(v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite, machine_id)
    values (p_bl_id, v_ligne.produit_id, v_ligne.quantite, v_ligne.machine_id);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL (modifiée)', current_date, p_bl_id);

    if v_ligne.machine_id is not null and not exists (
      select 1 from stock.machines where id = v_ligne.machine_id and bl_id = p_bl_id
    ) then
      perform stock.livrer_machine(v_ligne.machine_id, v_ligne.produit_id, p_bl_id,
                                   p_client_id, v_date, p_contact_details);
    end if;
  end loop;
end;
$$;

create or replace function stock.archiver_bl_complet(p_bl_id uuid, p_motif text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_machine uuid;
begin
  if not exists (
    select 1 from stock.bons_livraison
    where id = p_bl_id and archive_le is null
  ) then
    raise exception 'BL introuvable ou déjà archivé (id=%)', p_bl_id;
  end if;

  update stock.bons_livraison
  set archive_le = now(),
      archive_motif = p_motif,
      updated_at = now()
  where id = p_bl_id;

  delete from stock.mouvements where bl_id = p_bl_id;

  for v_machine in
    select machine_id from stock.bons_livraison_lignes
    where bl_id = p_bl_id and machine_id is not null
  loop
    perform stock.reprendre_machine(v_machine);
  end loop;
end;
$$;

create or replace function stock.restaurer_bl_complet(p_bl_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bl record;
  v_ligne record;
begin
  select * into v_bl
  from stock.bons_livraison
  where id = p_bl_id and archive_le is not null;

  if not found then
    raise exception 'BL introuvable ou déjà actif (id=%)', p_bl_id;
  end if;

  for v_ligne in
    select produit_id, quantite, machine_id
    from stock.bons_livraison_lignes
    where bl_id = p_bl_id
  loop
    insert into stock.mouvements (
      produit_id, type, quantite, client_id, note, date_mouvement, bl_id
    ) values (
      v_ligne.produit_id,
      'sortie',
      v_ligne.quantite,
      v_bl.client_id,
      'Livraison BL (restaurée)',
      v_bl.date_livraison,
      p_bl_id
    );

    if v_ligne.machine_id is not null then
      perform stock.livrer_machine(v_ligne.machine_id, v_ligne.produit_id, p_bl_id,
                                   v_bl.client_id, v_bl.date_livraison, v_bl.contact_details);
    end if;
  end loop;

  update stock.bons_livraison
  set archive_le = null,
      archive_motif = null,
      updated_at = now()
  where id = p_bl_id;
end;
$$;

-- ── Droits : service_role uniquement ────────────────────────────────────────

revoke all on stock.machines from public, anon, authenticated;
grant all on stock.machines to service_role;

revoke execute on function stock.verifier_mouvement_machine()   from public, anon, authenticated;
revoke execute on function stock.verifier_bascule_suivi_serie() from public, anon, authenticated;
revoke execute on function stock.entree_machines(uuid, text[], date, text, text) from public, anon, authenticated;
revoke execute on function stock.livrer_machine(uuid, uuid, uuid, uuid, date, text) from public, anon, authenticated;
revoke execute on function stock.reprendre_machine(uuid)        from public, anon, authenticated;
revoke execute on function stock.verifier_ligne_bl(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function stock.entree_machines(uuid, text[], date, text, text) to service_role;

commit;

notify pgrst, 'reload schema';
