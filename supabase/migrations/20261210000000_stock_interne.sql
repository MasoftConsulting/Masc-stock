-- =============================================================================
-- Stock interne (fournitures du bureau : gourdes, badges…)
--
-- Un produit « interne » appartient à MA SOFT et ne se livre pas aux clients :
-- il entre en stock normalement, sort en « usage interne » (sans client) et
-- n'apparaît jamais sur un BL ni dans les inventaires client. Les synthèses du
-- tableau de bord (activité) l'excluent, pour ne pas le mélanger aux
-- consommables et imprimantes.
--
-- Aucun objet du schéma ficheinter n'est modifié.
-- =============================================================================

begin;

alter table stock.produits
  add column if not exists interne boolean not null default false;

comment on column stock.produits.interne is
  'Fourniture interne MA SOFT (gourdes, badges…) : jamais livrée à un client ni sur un BL.';

-- ── Garde-fou : un article interne ne part pas chez un client ───────────────

create or replace function stock.verifier_mouvement_interne()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not coalesce((select interne from stock.produits where id = new.produit_id), false) then
    return new;
  end if;

  if new.bl_id is not null then
    raise exception 'Un article interne ne figure pas sur un bon de livraison.' using errcode = 'MS020';
  end if;
  if new.type in ('consommation', 'reprise') then
    raise exception 'Un article interne ne fait pas partie des inventaires client.' using errcode = 'MS020';
  end if;
  if new.type = 'sortie' and new.client_id is not null then
    raise exception 'Un article interne sort en usage interne, sans client.' using errcode = 'MS020';
  end if;

  return new;
end;
$$;

drop trigger if exists mouvements_verifier_interne on stock.mouvements;
create trigger mouvements_verifier_interne before insert on stock.mouvements
  for each row execute function stock.verifier_mouvement_interne();

-- Un produit déjà livré à des clients ne devient pas interne (historique mélangé).
create or replace function stock.verifier_bascule_interne()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.interne and not old.interne and exists (
    select 1 from stock.mouvements
    where produit_id = new.id and (client_id is not null or bl_id is not null)
  ) then
    raise exception 'Ce produit a déjà été livré à des clients : il ne peut pas devenir un article interne.'
      using errcode = 'MS021';
  end if;
  return new;
end;
$$;

drop trigger if exists produits_bascule_interne on stock.produits;
create trigger produits_bascule_interne before update of interne on stock.produits
  for each row execute function stock.verifier_bascule_interne();

-- ── Tableau de bord : activité hors articles internes ──────────────────────

create or replace function stock.synthese_mouvements(p_du date default null, p_au date default null)
returns table(type text, nb_mouvements integer, unites integer)
language sql
stable
set search_path = 'stock'
as $function$
  select
    m.type,
    count(*)::integer,
    sum(abs(m.quantite))::integer
  from mouvements m
  join produits p on p.id = m.produit_id
  where m.annule_par is null
    and m.annulation_de is null
    and not p.interne
    and (p_du is null or m.date_mouvement >= p_du)
    and (p_au is null or m.date_mouvement <= p_au)
  group by m.type;
$function$;

revoke execute on function stock.verifier_mouvement_interne() from public, anon, authenticated;
revoke execute on function stock.verifier_bascule_interne()   from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
