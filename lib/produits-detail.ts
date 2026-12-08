import "server-only";
import { clientSupabase, echecLecture } from "./supabase";
import type {
  DetailProduitClient,
  ProduitAvecClients,
} from "./types-stock";

type LigneRpcProduit = {
  produit_id: string;
  reference: string;
  nom: string;
  categorie_id: string | null;
  categorie_nom: string | null;
  description: string | null;
  compatibilite: string | null;
  seuil_alerte: number;
  actif: boolean;
  created_at: string;
  updated_at: string;
  stock_ma_soft: number | string;
  nb_clients: number | string;
  total_chez_clients: number | string;
};

/** Liste des produits avec, en plus, le nb de clients concernés et leur stock cumulé. */
export async function listerProduitsAvecClients(): Promise<ProduitAvecClients[]> {
  const [{ data, error }, suivis] = await Promise.all([
    clientSupabase().rpc("produits_avec_clients"),
    clientSupabase().from("produits").select("id").eq("suivi_serie", true),
  ]);
  if (error) echecLecture("produits/avec-clients", error);
  if (suivis.error) echecLecture("produits/suivi-serie", suivis.error);
  const suiviSerie = new Set((suivis.data ?? []).map((p) => p.id as string));

  return ((data ?? []) as LigneRpcProduit[]).map((r) => ({
    id: r.produit_id,
    reference: r.reference,
    nom: r.nom,
    categorie_id: r.categorie_id,
    categorie_nom: r.categorie_nom,
    description: r.description,
    compatibilite: r.compatibilite,
    seuil_alerte: r.seuil_alerte,
    actif: r.actif,
    suivi_serie: suiviSerie.has(r.produit_id),
    created_at: r.created_at,
    updated_at: r.updated_at,
    quantite: Number(r.stock_ma_soft),
    nb_clients: Number(r.nb_clients),
    total_chez_clients: Number(r.total_chez_clients),
  }));
}

/**
 * Détail par client pour tous les produits, regroupé par produit_id.
 * Une seule requête, ~N×M lignes (N produits, M clients). Pour 12 × 10 = 120 lignes,
 * c'est instantané.
 */
export async function listerDetailsClientsProduits(): Promise<
  Record<string, DetailProduitClient[]>
> {
  const { data, error } = await clientSupabase().rpc("details_produits_clients");
  if (error) echecLecture("produits/detail-clients", error);

  const grouped: Record<string, DetailProduitClient[]> = {};
  for (const d of (data ?? []) as DetailProduitClient[]) {
    if (!grouped[d.produit_id]) grouped[d.produit_id] = [];
    grouped[d.produit_id].push({
      ...d,
      livre: Number(d.livre),
      consomme: Number(d.consomme),
      repris: Number(d.repris),
      chez_client: Number(d.chez_client),
    });
  }
  return grouped;
}