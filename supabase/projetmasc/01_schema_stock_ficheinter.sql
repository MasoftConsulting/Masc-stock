-- Migration vers le projet Supabase « projetmasc » (wsohsmoscrbxeshumxpc)
-- Structure des schémas `stock` (MASC Stock) et `ficheinter` (MASC Fiche),
-- reconstruite le 03/12/2026 depuis le catalogue de l'ancien projet
-- (hhqojsbdmiybqvxwddsx).
--
-- Différences volontaires avec l'ancien projet :
--   * `public.touch_updated_at()` → `stock.touch_updated_at()` (le stock ne
--     dépend plus du schéma public) ;
--   * `public.print_point_status` → `ficheinter.print_point_status` ;
--   * plus aucune fonction exécutable par PUBLIC : service_role uniquement.

begin;

set local check_function_bodies = off;

-- ===========================================================================
-- Schémas et droits : service_role uniquement
-- ===========================================================================

create schema stock;
create schema ficheinter;

grant usage on schema stock, ficheinter to service_role;

alter default privileges in schema stock grant all on tables to service_role;
alter default privileges in schema stock grant all on sequences to service_role;
alter default privileges in schema stock grant execute on functions to service_role;
alter default privileges in schema ficheinter grant all on tables to service_role;
alter default privileges in schema ficheinter grant all on sequences to service_role;
alter default privileges in schema ficheinter grant execute on functions to service_role;

-- ===========================================================================
-- Types et séquences
-- ===========================================================================

create type ficheinter.print_point_status as enum ('actif', 'bientot');

create sequence stock.bl_numero_seq start 1 increment 1;
create sequence stock.commande_seq start 1 increment 1;

-- ===========================================================================
-- Fonctions (corps validés à l'exécution : check_function_bodies = off)
-- ===========================================================================

create or replace function stock.touch_updated_at()
returns trigger language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

create or replace function ficheinter.touch_updated_at()
returns trigger language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

create or replace function ficheinter.prochain_numero_fiche(annee integer)
returns text language plpgsql
set search_path = ''
as $function$
declare
  prefixe text := 'FI-' || annee::text || '-';
  suivant int;
begin
  select coalesce(max(substring(numero from '\d+$')::int), 0) + 1
    into suivant
    from ficheinter.fiches_intervention
   where numero like prefixe || '%';

  return prefixe || lpad(suivant::text, 3, '0');
end;
$function$;

create or replace function stock.proteger_mouvement()
returns trigger language plpgsql
set search_path = 'stock'
as $function$
begin
  if (new.produit_id, new.type, new.quantite, new.date_mouvement, new.annulation_de)
     is distinct from
     (old.produit_id, old.type, old.quantite, old.date_mouvement, old.annulation_de) then
    raise exception 'Un mouvement ne se modifie pas : annulez-le puis ressaisissez-le.'
      using errcode = 'MS003';
  end if;

  if old.annule_par is not null and new.annule_par is distinct from old.annule_par then
    raise exception 'Ce mouvement est déjà annulé.' using errcode = 'MS004';
  end if;

  return new;
end;
$function$;

create or replace function stock.verifier_stock_mouvement()
returns trigger language plpgsql
set search_path = 'stock'
as $function$
declare
  v_delta integer;
  v_stock integer;
begin
  if tg_op = 'INSERT' then
    v_delta := case new.type when 'sortie' then -new.quantite else new.quantite end;

    if v_delta < 0 then
      perform 1 from produits where id = new.produit_id for update;
      v_stock := stock_produit(new.produit_id);
      if v_stock + v_delta < 0 then
        raise exception 'Stock insuffisant : % disponible(s), % demandé(s).',
          v_stock, -v_delta
          using errcode = 'MS001';
      end if;
    end if;
    return new;
  end if;

  -- DELETE : entrées et sorties sont l'historique, on ne les efface pas,
  -- sauf celles d'un BL (modification ou suppression du bon).
  if old.type <> 'ajustement' and old.bl_id is null then
    raise exception 'Seuls les ajustements peuvent être supprimés. Les entrées et sorties sont conservées pour l''historique.'
      using errcode = 'MS002';
  end if;

  -- Supprimer un mouvement qui avait augmenté le stock le fait baisser.
  v_delta := case old.type when 'sortie' then old.quantite else -old.quantite end;
  if v_delta < 0 then
    perform 1 from produits where id = old.produit_id for update;
    v_stock := stock_produit(old.produit_id);
    if v_stock + v_delta < 0 then
      raise exception 'Suppression impossible : le stock deviendrait négatif (% disponible(s)).',
        v_stock
        using errcode = 'MS001';
    end if;
  end if;
  return old;
end;
$function$;

create or replace function stock.stock_produit(p_produit_id uuid)
returns integer language sql stable
set search_path = 'stock'
as $function$
  select coalesce(sum(
    case type
      when 'sortie' then -quantite
      else quantite
    end), 0)::integer
  from mouvements
  where produit_id = p_produit_id;
$function$;

create or replace function stock.valider_inventaire(p_comptes jsonb, p_note text default null)
returns integer language plpgsql
set search_path = 'stock'
as $function$
declare
  v_ligne    jsonb;
  v_produit  uuid;
  v_compte   integer;
  v_stock    integer;
  v_nombre   integer := 0;
begin
  if jsonb_typeof(p_comptes) <> 'array' then
    raise exception 'Format de comptage invalide.' using errcode = '22023';
  end if;

  for v_ligne in select * from jsonb_array_elements(p_comptes) loop
    v_produit := (v_ligne ->> 'produit_id')::uuid;
    v_compte  := (v_ligne ->> 'compte')::integer;

    if v_compte is null or v_compte < 0 then
      raise exception 'Quantité comptée invalide.' using errcode = '22023';
    end if;

    perform 1 from produits where id = v_produit for update;
    if not found then
      raise exception 'Produit introuvable.' using errcode = '23503';
    end if;

    v_stock := stock_produit(v_produit);

    if v_compte <> v_stock then
      insert into mouvements (date_mouvement, produit_id, type, quantite, note)
      values (current_date, v_produit, 'ajustement', v_compte - v_stock,
              coalesce(nullif(trim(p_note), ''), 'Inventaire physique'));
      v_nombre := v_nombre + 1;
    end if;
  end loop;

  return v_nombre;
end;
$function$;

create or replace function stock.annuler_mouvement(p_id uuid, p_motif text)
returns uuid language plpgsql
set search_path = 'stock'
as $function$
declare
  v_original    mouvements%rowtype;
  v_annulation  uuid;
  v_motif       text := nullif(trim(p_motif), '');
begin
  if v_motif is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;

  select * into v_original from mouvements where id = p_id for update;
  if not found then
    raise exception 'Mouvement introuvable.' using errcode = 'P0002';
  end if;
  if v_original.annule_par is not null then
    raise exception 'Ce mouvement est déjà annulé.' using errcode = 'MS004';
  end if;
  if v_original.annulation_de is not null then
    raise exception 'Une annulation ne s''annule pas : ressaisissez le mouvement.' using errcode = 'MS004';
  end if;

  -- Effet inverse sur le stock. Le trigger de stock refuse l'annulation si
  -- elle rendait le stock négatif (ex. annuler une entrée déjà ressortie).
  insert into mouvements (date_mouvement, produit_id, type, quantite, client_id, note, annulation_de)
  values (
    current_date,
    v_original.produit_id,
    'ajustement',
    case v_original.type when 'sortie' then v_original.quantite else -v_original.quantite end,
    v_original.client_id,
    'Annulation : ' || v_motif,
    v_original.id
  )
  returning id into v_annulation;

  update mouvements set annule_par = v_annulation where id = v_original.id;

  return v_annulation;
end;
$function$;

create or replace function stock.supprimer_bl_complet(p_bl_id uuid)
returns void language plpgsql security definer
set search_path = ''
as $function$
begin
  delete from stock.mouvements where bl_id = p_bl_id;
  delete from stock.bons_livraison where id = p_bl_id;
end;
$function$;

create or replace function stock.resume_livraisons_clients(p_du date default null, p_au date default null)
returns table(client_id uuid, nb_livraisons integer, unites integer, nb_produits integer, derniere_livraison date)
language sql stable
set search_path = 'stock'
as $function$
  select
    m.client_id,
    count(*)::integer,
    sum(m.quantite)::integer,
    count(distinct m.produit_id)::integer,
    max(m.date_mouvement)
  from mouvements m
  where m.type = 'sortie'
    and m.annule_par is null
    and m.client_id is not null
    and (p_du is null or m.date_mouvement >= p_du)
    and (p_au is null or m.date_mouvement <= p_au)
  group by m.client_id;
$function$;

create or replace function stock.fiche_client(p_client_id uuid, p_du date default null, p_au date default null)
returns table(produit_id uuid, reference text, nom text, categorie_nom text, unites integer, nb_livraisons integer, premiere_livraison date, derniere_livraison date)
language sql stable
set search_path = 'stock'
as $function$
  select
    p.id,
    p.reference,
    p.nom,
    c.nom,
    sum(m.quantite)::integer,
    count(*)::integer,
    min(m.date_mouvement),
    max(m.date_mouvement)
  from mouvements m
  join produits p on p.id = m.produit_id
  left join categories c on c.id = p.categorie_id
  where m.type = 'sortie'
    and m.annule_par is null
    and m.client_id = p_client_id
    and (p_du is null or m.date_mouvement >= p_du)
    and (p_au is null or m.date_mouvement <= p_au)
  group by p.id, p.reference, p.nom, c.nom
  order by sum(m.quantite) desc, p.reference;
$function$;

create or replace function stock.synthese_mouvements(p_du date default null, p_au date default null)
returns table(type text, nb_mouvements integer, unites integer)
language sql stable
set search_path = 'stock'
as $function$
  select
    m.type,
    count(*)::integer,
    sum(abs(m.quantite))::integer
  from mouvements m
  where m.annule_par is null
    and m.annulation_de is null
    and (p_du is null or m.date_mouvement >= p_du)
    and (p_au is null or m.date_mouvement <= p_au)
  group by m.type;
$function$;

create or replace function stock.creer_bl_complet(p_client_id uuid, p_contact_noms text, p_contact_details text, p_emis_par text, p_signature text, p_lignes jsonb)
returns uuid language plpgsql security definer
set search_path = ''
as $function$
declare
  v_bl_id uuid;
  v_ligne record;
begin
  insert into stock.bons_livraison (client_id, contact_noms, contact_details, emis_par, signature_client)
  values (p_client_id, p_contact_noms, p_contact_details, p_emis_par, p_signature)
  returning id into v_bl_id;

  for v_ligne in select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer) loop
    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite)
    values (v_bl_id, v_ligne.produit_id, v_ligne.quantite);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL', current_date, v_bl_id);
  end loop;

  return v_bl_id;
end;
$function$;

create or replace function stock.modifier_bl_complet(p_bl_id uuid, p_client_id uuid, p_contact_noms text, p_contact_details text, p_emis_par text, p_signature text, p_lignes jsonb)
returns void language plpgsql security definer
set search_path = ''
as $function$
declare
  v_ligne record;
begin
  -- 1. Mise à jour de l'en-tête du BL
  update stock.bons_livraison
  set client_id = p_client_id,
      contact_noms = p_contact_noms,
      contact_details = p_contact_details,
      emis_par = p_emis_par,
      signature_client = p_signature,
      updated_at = now()
  where id = p_bl_id;

  -- 2. On supprime les anciens mouvements (cela remet automatiquement l'ancien stock)
  delete from stock.mouvements where bl_id = p_bl_id;

  -- 3. On supprime les anciennes lignes du BL
  delete from stock.bons_livraison_lignes where bl_id = p_bl_id;

  -- 4. On insère les nouvelles lignes et les nouveaux mouvements
  for v_ligne in select * from jsonb_to_recordset(p_lignes) as x(produit_id uuid, quantite integer) loop
    insert into stock.bons_livraison_lignes (bl_id, produit_id, quantite)
    values (p_bl_id, v_ligne.produit_id, v_ligne.quantite);

    insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement, bl_id)
    values (v_ligne.produit_id, 'sortie', v_ligne.quantite, p_client_id, 'Livraison BL (modifiée)', current_date, p_bl_id);
  end loop;
end;
$function$;

create or replace function stock.archiver_bl_complet(p_bl_id uuid, p_motif text default null)
returns void language plpgsql security definer
set search_path = ''
as $function$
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
end;
$function$;

create or replace function stock.restaurer_bl_complet(p_bl_id uuid)
returns void language plpgsql security definer
set search_path = ''
as $function$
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
    select produit_id, quantite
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
  end loop;

  update stock.bons_livraison
  set archive_le = null,
      archive_motif = null,
      updated_at = now()
  where id = p_bl_id;
end;
$function$;

create or replace function stock.solde_client_par_produit(p_client_id uuid)
returns table(produit_id uuid, reference text, nom text, categorie_nom text, quantite_livree bigint, quantite_consommee bigint, quantite_reprise bigint, solde bigint)
language sql security definer
set search_path = ''
as $function$
  select
    p.id as produit_id,
    p.reference,
    p.nom,
    c.nom as categorie_nom,
    coalesce(sum(case when m.type = 'sortie'       then m.quantite else 0 end), 0) as quantite_livree,
    coalesce(sum(case when m.type = 'consommation' then m.quantite else 0 end), 0) as quantite_consommee,
    coalesce(sum(case when m.type = 'reprise'      then m.quantite else 0 end), 0) as quantite_reprise,
    (
      coalesce(sum(case when m.type = 'sortie'       then m.quantite else 0 end), 0)
      - coalesce(sum(case when m.type = 'consommation' then m.quantite else 0 end), 0)
      + coalesce(sum(case when m.type = 'reprise'      then m.quantite else 0 end), 0)
    ) as solde
  from stock.produits p
  left join stock.categories c on c.id = p.categorie_id
  left join stock.mouvements m on m.produit_id = p.id
    and m.client_id = p_client_id
    and m.annule_par is null
  where p.actif = true
  group by p.id, p.reference, p.nom, c.nom
  having (
    coalesce(sum(case when m.type = 'sortie'       then m.quantite else 0 end), 0)
    - coalesce(sum(case when m.type = 'consommation' then m.quantite else 0 end), 0)
    + coalesce(sum(case when m.type = 'reprise'      then m.quantite else 0 end), 0)
  ) != 0
     or exists (
       select 1 from stock.mouvements m2
       where m2.produit_id = p.id
         and m2.client_id = p_client_id
         and m2.type in ('sortie', 'consommation', 'reprise')
     )
  order by p.reference;
$function$;

create or replace function stock.valider_inventaire_client(p_client_id uuid, p_note text, p_lignes jsonb)
returns uuid language plpgsql security definer
set search_path = ''
as $function$
declare
  v_inventaire_id uuid;
  v_ligne record;
  v_ecart integer;
begin
  insert into stock.inventaires_client (client_id, note)
  values (p_client_id, p_note)
  returning id into v_inventaire_id;

  for v_ligne in
    select * from jsonb_to_recordset(p_lignes)
      as x(produit_id uuid, quantite_theorique int, quantite_comptee int)
  loop
    v_ecart := v_ligne.quantite_comptee - v_ligne.quantite_theorique;

    insert into stock.inventaires_client_lignes (
      inventaire_id, produit_id, quantite_theorique, quantite_comptee, ecart
    ) values (
      v_inventaire_id, v_ligne.produit_id,
      v_ligne.quantite_theorique, v_ligne.quantite_comptee, v_ecart
    );

    if v_ecart < 0 then
      insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement)
      values (v_ligne.produit_id, 'consommation', -v_ecart, p_client_id,
              'Inventaire client (consommation)', current_date);
    elsif v_ecart > 0 then
      insert into stock.mouvements (produit_id, type, quantite, client_id, note, date_mouvement)
      values (v_ligne.produit_id, 'reprise', v_ecart, p_client_id,
              'Inventaire client (reprise)', current_date);
    end if;
  end loop;

  return v_inventaire_id;
end;
$function$;

create or replace function stock.equipement_matche_compatibilite(p_marque_modele text, p_compatibilite text)
returns boolean language plpgsql immutable
as $function$
declare
  v_modele_norm text;
  v_patterns text[];
  v_pattern text;
  v_pattern_norm text;
  v_pattern_regex text;
begin
  if p_marque_modele is null or p_compatibilite is null then
    return false;
  end if;

  v_modele_norm := lower(regexp_replace(p_marque_modele, '[^a-zA-Z0-9]', '', 'g'));

  v_patterns := string_to_array(
    regexp_replace(p_compatibilite, '\s*[,;|/\r\n]+\s*', ',', 'g'),
    ','
  );

  foreach v_pattern in array v_patterns loop
    v_pattern := trim(v_pattern);
    if v_pattern = '' then continue; end if;

    v_pattern_norm := lower(regexp_replace(v_pattern, '[^a-zA-Z0-9]', '', 'g'));
    if v_pattern_norm = '' then continue; end if;

    v_pattern_regex := replace(v_pattern_norm, 'xx', '[a-z0-9]{2}');

    if v_modele_norm ~ v_pattern_regex then
      return true;
    end if;
  end loop;

  return false;
end;
$function$;

create or replace function stock.produits_avec_clients()
returns table(produit_id uuid, reference text, nom text, categorie_id uuid, categorie_nom text, description text, compatibilite text, seuil_alerte integer, actif boolean, created_at timestamptz, updated_at timestamptz, stock_ma_soft bigint, nb_clients bigint, total_chez_clients bigint)
language sql security definer
set search_path = ''
as $function$
  with
  stock_ma as (
    select produit_id, sum(
      case type
        when 'entree' then quantite
        when 'sortie' then -quantite
        when 'ajustement' then quantite
        else 0
      end
    ) as quantite
    from stock.mouvements
    where annule_par is null
    group by produit_id
  ),
  soldes_client as (
    select
      m.produit_id,
      m.client_id,
      sum(case when m.type = 'sortie' then m.quantite else 0 end)
        - sum(case when m.type = 'consommation' then m.quantite else 0 end)
        + sum(case when m.type = 'reprise' then m.quantite else 0 end) as solde
    from stock.mouvements m
    where m.client_id is not null
      and m.annule_par is null
      and m.type in ('sortie', 'consommation', 'reprise')
    group by m.produit_id, m.client_id
  ),
  clients_avec_machine as (
    select distinct p.id as produit_id, e.client_id
    from stock.produits p
    inner join ficheinter.equipements e
      on stock.equipement_matche_compatibilite(e.marque_modele, p.compatibilite)
  ),
  clients_concernes as (
    select produit_id, client_id from clients_avec_machine
    union
    select produit_id, client_id from soldes_client
  ),
  agg_concernes as (
    select produit_id, count(*) as nb
    from clients_concernes
    group by produit_id
  ),
  agg_soldes as (
    select produit_id, sum(solde) as total
    from soldes_client
    group by produit_id
  )
  select
    p.id,
    p.reference,
    p.nom,
    p.categorie_id,
    c.nom,
    p.description,
    p.compatibilite,
    p.seuil_alerte,
    p.actif,
    p.created_at,
    p.updated_at,
    coalesce(sm.quantite, 0)::bigint,
    coalesce(ac.nb, 0)::bigint,
    coalesce(ags.total, 0)::bigint
  from stock.produits p
  left join stock.categories c on c.id = p.categorie_id
  left join stock_ma sm on sm.produit_id = p.id
  left join agg_concernes ac on ac.produit_id = p.id
  left join agg_soldes ags on ags.produit_id = p.id
  order by p.reference;
$function$;

create or replace function stock.details_produits_clients()
returns table(produit_id uuid, client_id uuid, client_nom text, machines text, livre bigint, consomme bigint, repris bigint, chez_client bigint)
language sql security definer
set search_path = ''
as $function$
  with
  clients_avec_machine as (
    select distinct p.id as produit_id, e.client_id
    from stock.produits p
    inner join ficheinter.equipements e
      on stock.equipement_matche_compatibilite(e.marque_modele, p.compatibilite)
  ),
  clients_livres as (
    select distinct m.produit_id, m.client_id
    from stock.mouvements m
    where m.client_id is not null
      and m.annule_par is null
      and m.type in ('sortie', 'consommation', 'reprise')
  ),
  clients_concernes as (
    select produit_id, client_id from clients_avec_machine
    union
    select produit_id, client_id from clients_livres
  ),
  machines_par_pc as (
    select
      p.id as produit_id,
      e.client_id,
      string_agg(distinct e.marque_modele, ', ' order by e.marque_modele) as machines
    from stock.produits p
    inner join ficheinter.equipements e
      on stock.equipement_matche_compatibilite(e.marque_modele, p.compatibilite)
    where e.marque_modele is not null
    group by p.id, e.client_id
  ),
  mvt_par_pc as (
    select
      m.produit_id,
      m.client_id,
      sum(case when m.type = 'sortie' then m.quantite else 0 end) as livre,
      sum(case when m.type = 'consommation' then m.quantite else 0 end) as consomme,
      sum(case when m.type = 'reprise' then m.quantite else 0 end) as repris
    from stock.mouvements m
    where m.client_id is not null
      and m.annule_par is null
      and m.type in ('sortie', 'consommation', 'reprise')
    group by m.produit_id, m.client_id
  )
  select
    cc.produit_id,
    c.id,
    c.nom,
    coalesce(mp.machines, ''),
    coalesce(mv.livre, 0)::bigint,
    coalesce(mv.consomme, 0)::bigint,
    coalesce(mv.repris, 0)::bigint,
    (coalesce(mv.livre, 0) - coalesce(mv.consomme, 0) + coalesce(mv.repris, 0))::bigint
  from clients_concernes cc
  inner join ficheinter.clients c on c.id = cc.client_id
  left join machines_par_pc mp on mp.produit_id = cc.produit_id and mp.client_id = cc.client_id
  left join mvt_par_pc mv on mv.produit_id = cc.produit_id and mv.client_id = cc.client_id
  order by cc.produit_id, c.nom;
$function$;

-- ===========================================================================
-- Tables
-- ===========================================================================

create table ficheinter.clients (id uuid default gen_random_uuid() not null, nom text not null, adresse text, contact text, telephone text, email text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table ficheinter.codes_mfa (id uuid default gen_random_uuid() not null, user_key text not null, code_hash text not null, email text, tentatives integer default 0 not null, expire_le timestamp with time zone not null, created_at timestamp with time zone default now() not null);
create table ficheinter.contacts (id uuid default gen_random_uuid() not null, client_id uuid not null, nom text not null, poste text, email text, telephone text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table ficheinter.equipements (id uuid default gen_random_uuid() not null, client_id uuid not null, marque_modele text, numero_serie text, adresse_ip text, localisation text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table ficheinter.fiches_intervention (id uuid default gen_random_uuid() not null, numero text not null, date_intervention date, heure_arrivee text, heure_depart text, facturable text, societe text, adresse text, contact text, telephone text, email text, technicien text, types text[] default '{}'::text[] not null, type_autre text, marque_modele text, numero_serie text, adresse_ip text, localisation text, compteur_nb text, compteur_nb_valide boolean default false not null, compteur_couleur text, compteur_couleur_valide boolean default false not null, detail text, resultat text, commentaires text, tests text[] default '{}'::text[] not null, tests_autres text, recommandations text, client_nom text, client_fonction text, signature_client text, signature_technicien text, statut text default 'brouillon'::text not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, technicien_id uuid, client_id uuid, equipement_id uuid, scan_chemin text, scan_nom text, scan_type text, scan_taille integer, scan_ajoute_le timestamp with time zone, archivee boolean default false not null, archivee_le timestamp with time zone);
create table ficheinter.journal (id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, action text not null, table_cible text, ligne_id uuid, acteur_id uuid, acteur_nom text, details jsonb);
create table ficheinter.print_points (id bigint generated always as identity not null, name text not null, location text not null, hours text not null, status ficheinter.print_point_status default 'bientot'::ficheinter.print_point_status not null, latitude numeric(10,7), longitude numeric(10,7), "position" integer default 0 not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table ficheinter.settings (id bigint generated always as identity not null, key text not null, value text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table ficheinter.techniciens (id uuid default gen_random_uuid() not null, nom text not null, code_hash text not null, role text default 'technicien'::text not null, actif boolean default true not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, email text);

create table stock.bons_livraison (id uuid default gen_random_uuid() not null, numero text default ((('BL-'::text || to_char(now(), 'YYYYMMDD'::text)) || '-'::text) || lpad((nextval('stock.bl_numero_seq'::regclass))::text, 3, '0'::text)) not null, date_livraison date default CURRENT_DATE not null, client_id uuid not null, contact_noms text, contact_details text, numero_commande text default ((('CMD-'::text || to_char(now(), 'YYYYMM'::text)) || '-'::text) || lpad((nextval('stock.commande_seq'::regclass))::text, 3, '0'::text)), emis_par text not null, signature_client text, statut text default 'valide'::text not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, archive_le timestamp with time zone, archive_motif text, scan_chemin text, scan_nom text, scan_type text, scan_joint_le timestamp with time zone);
create table stock.bons_livraison_lignes (id uuid default gen_random_uuid() not null, bl_id uuid not null, produit_id uuid not null, quantite integer not null, created_at timestamp with time zone default now() not null);
create table stock.categories (id uuid default gen_random_uuid() not null, nom text not null, description text, actif boolean default true not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table stock.inventaires_client (id uuid default gen_random_uuid() not null, client_id uuid not null, date_inventaire date default CURRENT_DATE not null, note text, created_at timestamp with time zone default now() not null);
create table stock.inventaires_client_lignes (id uuid default gen_random_uuid() not null, inventaire_id uuid not null, produit_id uuid not null, quantite_theorique integer not null, quantite_comptee integer not null, ecart integer not null);
create table stock.mouvements (id uuid default gen_random_uuid() not null, date_mouvement date default CURRENT_DATE not null, produit_id uuid not null, type text not null, quantite integer not null, client_id uuid, fournisseur text, note text, created_at timestamp with time zone default now() not null, annule_par uuid, annulation_de uuid, bl_id uuid);
create table stock.produits (id uuid default gen_random_uuid() not null, reference text not null, nom text not null, categorie_id uuid, description text, seuil_alerte integer default 0 not null, actif boolean default true not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, compatibilite text);

alter sequence stock.bl_numero_seq owned by stock.bons_livraison.numero;
alter sequence stock.commande_seq owned by stock.bons_livraison.numero_commande;

-- ===========================================================================
-- Clés primaires, unicité, CHECK
-- ===========================================================================

alter table ficheinter.clients add constraint clients_pkey primary key (id);
alter table ficheinter.clients add constraint clients_nom_key unique (nom);
alter table ficheinter.codes_mfa add constraint codes_mfa_pkey primary key (id);
alter table ficheinter.codes_mfa add constraint codes_mfa_user_key_key unique (user_key);
alter table ficheinter.contacts add constraint contacts_pkey primary key (id);
alter table ficheinter.equipements add constraint equipements_pkey primary key (id);
alter table ficheinter.fiches_intervention add constraint fiches_intervention_pkey primary key (id);
alter table ficheinter.fiches_intervention add constraint fiches_intervention_numero_key unique (numero);
alter table ficheinter.journal add constraint journal_pkey primary key (id);
alter table ficheinter.print_points add constraint print_points_pkey primary key (id);
alter table ficheinter.print_points add constraint print_points_name_key unique (name);
alter table ficheinter.settings add constraint settings_pkey primary key (id);
alter table ficheinter.settings add constraint settings_key_key unique (key);
alter table ficheinter.techniciens add constraint techniciens_pkey primary key (id);
alter table ficheinter.techniciens add constraint techniciens_code_hash_key unique (code_hash);

alter table stock.bons_livraison add constraint bons_livraison_pkey primary key (id);
alter table stock.bons_livraison add constraint bons_livraison_numero_key unique (numero);
alter table stock.bons_livraison_lignes add constraint bons_livraison_lignes_pkey primary key (id);
alter table stock.bons_livraison_lignes add constraint bons_livraison_lignes_quantite_check check ((quantite > 0));
alter table stock.categories add constraint categories_pkey primary key (id);
alter table stock.categories add constraint categories_nom_key unique (nom);
alter table stock.inventaires_client add constraint inventaires_client_pkey primary key (id);
alter table stock.inventaires_client_lignes add constraint inventaires_client_lignes_pkey primary key (id);
alter table stock.mouvements add constraint mouvements_pkey primary key (id);
alter table stock.mouvements add constraint mouvements_annulation_de_key unique (annulation_de);
alter table stock.mouvements add constraint mouvements_annule_par_key unique (annule_par);
alter table stock.mouvements add constraint mouvements_quantite_check check (
  case type
    when 'entree'::text then (quantite > 0)
    when 'sortie'::text then (quantite > 0)
    when 'consommation'::text then (quantite > 0)
    when 'reprise'::text then (quantite > 0)
    when 'ajustement'::text then (quantite <> 0)
    else false
  end);
alter table stock.mouvements add constraint mouvements_type_check check ((type = any (array['entree'::text, 'sortie'::text, 'ajustement'::text, 'consommation'::text, 'reprise'::text])));
alter table stock.produits add constraint produits_pkey primary key (id);
alter table stock.produits add constraint produits_reference_key unique (reference);
alter table stock.produits add constraint produits_seuil_alerte_check check ((seuil_alerte >= 0));

-- ===========================================================================
-- Index
-- ===========================================================================

create index clients_nom_idx on ficheinter.clients using btree (nom);
create index codes_mfa_expire_idx on ficheinter.codes_mfa using btree (expire_le);
create index contacts_client_idx on ficheinter.contacts using btree (client_id);
create index contacts_nom_idx on ficheinter.contacts using btree (nom);
create index equipements_client_idx on ficheinter.equipements using btree (client_id);
create index equipements_serie_idx on ficheinter.equipements using btree (numero_serie);
create index fiches_intervention_archivee_idx on ficheinter.fiches_intervention using btree (archivee, created_at desc);
create index fiches_intervention_client_idx on ficheinter.fiches_intervention using btree (client_id);
create index fiches_intervention_date_idx on ficheinter.fiches_intervention using btree (date_intervention desc nulls last);
create index fiches_intervention_equipement_idx on ficheinter.fiches_intervention using btree (equipement_id);
create index fiches_intervention_numero_idx on ficheinter.fiches_intervention using btree (numero desc);
create index fiches_intervention_societe_idx on ficheinter.fiches_intervention using btree (societe);
create index journal_acteur_idx on ficheinter.journal using btree (acteur_id, created_at desc);
create index journal_action_idx on ficheinter.journal using btree (action, created_at desc);
create index journal_created_idx on ficheinter.journal using btree (created_at desc);
create index techniciens_email_idx on ficheinter.techniciens using btree (email) where (email is not null);
create index techniciens_nom_idx on ficheinter.techniciens using btree (nom);
create index techniciens_role_actif_idx on ficheinter.techniciens using btree (role, actif);

create index bons_livraison_archive_le_idx on stock.bons_livraison using btree (archive_le) where (archive_le is not null);
create index bons_livraison_client_idx on stock.bons_livraison using btree (client_id, date_livraison desc);
create index bons_livraison_lignes_bl_idx on stock.bons_livraison_lignes using btree (bl_id);
create index categories_nom_idx on stock.categories using btree (nom);
create index inventaires_client_client_idx on stock.inventaires_client using btree (client_id, date_inventaire desc);
create index inventaires_client_lignes_inv_idx on stock.inventaires_client_lignes using btree (inventaire_id);
create index mouvements_client_idx on stock.mouvements using btree (client_id, date_mouvement desc);
create index mouvements_date_idx on stock.mouvements using btree (date_mouvement desc);
create index mouvements_produit_idx on stock.mouvements using btree (produit_id, date_mouvement desc);
create index produits_categorie_idx on stock.produits using btree (categorie_id);
create index produits_nom_idx on stock.produits using btree (nom);

-- ===========================================================================
-- Clés étrangères
-- ===========================================================================

alter table ficheinter.contacts add constraint contacts_client_id_fkey foreign key (client_id) references ficheinter.clients(id) on delete cascade;
alter table ficheinter.equipements add constraint equipements_client_id_fkey foreign key (client_id) references ficheinter.clients(id) on delete cascade;
alter table ficheinter.fiches_intervention add constraint fiches_intervention_client_id_fkey foreign key (client_id) references ficheinter.clients(id) on delete set null;
alter table ficheinter.fiches_intervention add constraint fiches_intervention_equipement_id_fkey foreign key (equipement_id) references ficheinter.equipements(id) on delete set null;
alter table ficheinter.fiches_intervention add constraint fiches_intervention_technicien_id_fkey foreign key (technicien_id) references ficheinter.techniciens(id) on delete set null;

alter table stock.bons_livraison add constraint bons_livraison_client_id_fkey foreign key (client_id) references ficheinter.clients(id) on delete restrict;
alter table stock.bons_livraison_lignes add constraint bons_livraison_lignes_bl_id_fkey foreign key (bl_id) references stock.bons_livraison(id) on delete cascade;
alter table stock.bons_livraison_lignes add constraint bons_livraison_lignes_produit_id_fkey foreign key (produit_id) references stock.produits(id) on delete restrict;
alter table stock.inventaires_client add constraint inventaires_client_client_id_fkey foreign key (client_id) references ficheinter.clients(id);
alter table stock.inventaires_client_lignes add constraint inventaires_client_lignes_inventaire_id_fkey foreign key (inventaire_id) references stock.inventaires_client(id) on delete cascade;
alter table stock.inventaires_client_lignes add constraint inventaires_client_lignes_produit_id_fkey foreign key (produit_id) references stock.produits(id);
alter table stock.mouvements add constraint mouvements_annulation_de_fkey foreign key (annulation_de) references stock.mouvements(id);
alter table stock.mouvements add constraint mouvements_annule_par_fkey foreign key (annule_par) references stock.mouvements(id);
alter table stock.mouvements add constraint mouvements_bl_id_fkey foreign key (bl_id) references stock.bons_livraison(id) on delete cascade;
alter table stock.mouvements add constraint mouvements_client_id_fkey foreign key (client_id) references ficheinter.clients(id) on delete set null;
alter table stock.mouvements add constraint mouvements_produit_id_fkey foreign key (produit_id) references stock.produits(id) on delete restrict;
alter table stock.produits add constraint produits_categorie_id_fkey foreign key (categorie_id) references stock.categories(id) on delete restrict;

-- ===========================================================================
-- Vue
-- ===========================================================================

create view stock.stock_actuel with (security_invoker = true) as
  select p.id,
    p.reference,
    p.nom,
    p.categorie_id,
    c.nom as categorie_nom,
    p.seuil_alerte,
    (coalesce(sum(
        case m.type
            when 'entree'::text then m.quantite
            when 'sortie'::text then (- m.quantite)
            when 'ajustement'::text then m.quantite
            else 0
        end), (0)::bigint))::integer as quantite,
    p.actif
   from ((stock.produits p
     left join stock.categories c on ((c.id = p.categorie_id)))
     left join stock.mouvements m on ((m.produit_id = p.id)))
  group by p.id, c.nom;

-- ===========================================================================
-- Déclencheurs
-- ===========================================================================

create trigger categories_touch before update on stock.categories for each row execute function stock.touch_updated_at();
create trigger produits_touch before update on stock.produits for each row execute function stock.touch_updated_at();
create trigger mouvements_proteger before update on stock.mouvements for each row execute function stock.proteger_mouvement();
create trigger mouvements_verifier_stock before insert or delete on stock.mouvements for each row execute function stock.verifier_stock_mouvement();

create trigger techniciens_touch before update on ficheinter.techniciens for each row execute function ficheinter.touch_updated_at();
create trigger clients_touch before update on ficheinter.clients for each row execute function ficheinter.touch_updated_at();
create trigger contacts_touch before update on ficheinter.contacts for each row execute function ficheinter.touch_updated_at();
create trigger equipements_touch before update on ficheinter.equipements for each row execute function ficheinter.touch_updated_at();
create trigger fiches_intervention_touch before update on ficheinter.fiches_intervention for each row execute function ficheinter.touch_updated_at();
create trigger print_points_touch_updated_at before update on ficheinter.print_points for each row execute function ficheinter.touch_updated_at();
create trigger settings_touch_updated_at before update on ficheinter.settings for each row execute function ficheinter.touch_updated_at();

-- ===========================================================================
-- RLS et policies
-- ===========================================================================

alter table ficheinter.clients enable row level security;
alter table ficheinter.codes_mfa enable row level security;
alter table ficheinter.contacts enable row level security;
alter table ficheinter.equipements enable row level security;
alter table ficheinter.fiches_intervention enable row level security;
alter table ficheinter.journal enable row level security;
alter table ficheinter.print_points enable row level security;
alter table ficheinter.settings enable row level security;
alter table ficheinter.techniciens enable row level security;
alter table stock.bons_livraison enable row level security;
alter table stock.bons_livraison_lignes enable row level security;
alter table stock.categories enable row level security;
alter table stock.inventaires_client enable row level security;
alter table stock.inventaires_client_lignes enable row level security;
alter table stock.mouvements enable row level security;
alter table stock.produits enable row level security;

create policy "print_points lecture publique" on ficheinter.print_points as permissive for select to anon, authenticated using (true);
create policy "print_points écriture authentifiée" on ficheinter.print_points as permissive for all to authenticated using (true) with check (true);
create policy "settings lecture publique" on ficheinter.settings as permissive for select to anon, authenticated using (true);
create policy "settings écriture authentifiée" on ficheinter.settings as permissive for all to authenticated using (true) with check (true);

-- ===========================================================================
-- Commentaires
-- ===========================================================================

comment on column ficheinter.fiches_intervention.statut is 'brouillon | signee | reussie (scan de la fiche papier associé)';
comment on column stock.bons_livraison.scan_chemin is 'Chemin du scan du BL signé dans le bucket bl-scans. Renseigné = BL verrouillé (plus d''impression ni de modification).';

-- ===========================================================================
-- Droits finaux
-- ===========================================================================

grant all on all tables in schema stock, ficheinter to service_role;
grant all on all sequences in schema stock, ficheinter to service_role;
grant execute on all functions in schema stock, ficheinter to service_role;

revoke all on all tables in schema stock, ficheinter from anon, authenticated;
revoke all on all sequences in schema stock, ficheinter from anon, authenticated;
revoke execute on all functions in schema stock, ficheinter from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
