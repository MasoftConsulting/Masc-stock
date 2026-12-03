-- MASC Stock — tables partagées déplacées dans le schéma `ficheinter`
--
-- Le 03/12/2026, masc-fiche a déplacé ses tables (clients, equipements,
-- contacts, journal, …) de `public` vers `ficheinter`
-- (migration 20261203120000_schema_ficheinter.sql du dépôt masc-fiche).
--
-- Les clés étrangères du stock (mouvements.client_id, bons_livraison.client_id)
-- ont suivi automatiquement. En revanche, le corps de ces deux fonctions
-- nomme les tables en toutes lettres (`search_path = ''`) : il échouait
-- depuis le déplacement. On les recrée à l'identique, avec `ficheinter`.
--
-- `create or replace` conserve le propriétaire et les droits d'exécution.

begin;

create or replace function stock.produits_avec_clients()
returns table(
  produit_id uuid, reference text, nom text, categorie_id uuid,
  categorie_nom text, description text, compatibilite text,
  seuil_alerte integer, actif boolean, created_at timestamptz,
  updated_at timestamptz, stock_ma_soft bigint, nb_clients bigint,
  total_chez_clients bigint
)
language sql
security definer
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
returns table(
  produit_id uuid, client_id uuid, client_nom text, machines text,
  livre bigint, consomme bigint, repris bigint, chez_client bigint
)
language sql
security definer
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

notify pgrst, 'reload schema';

commit;
