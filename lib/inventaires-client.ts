import "server-only";
import { clientSupabase, echecLecture } from "./supabase";
import type {
  InventaireClient,
  LigneInventaireClient,
  SoldeClientProduit,
} from "./types-stock";

const TABLE_INV = "inventaires_client";
const TABLE_LIGNES = "inventaires_client_lignes";

/** Solde actuel chez le client : livré − consommé + repris, par produit. */
export async function soldesClient(clientId: string): Promise<SoldeClientProduit[]> {
  const { data, error } = await clientSupabase().rpc("solde_client_par_produit", {
    p_client_id: clientId,
  });
  if (error) echecLecture("inventaires-client/soldes", error);

  // Les machines suivies par numéro de série ne se « consomment » pas.
  const suivis = await clientSupabase().from("produits").select("id").eq("suivi_serie", true);
  if (suivis.error) echecLecture("inventaires-client/suivi-serie", suivis.error);
  const machines = new Set((suivis.data ?? []).map((p) => p.id as string));
  return ((data ?? []) as SoldeClientProduit[]).filter((s) => !machines.has(s.produit_id));
}

export async function listerInventairesClient(clientId: string): Promise<InventaireClient[]> {
  const { data, error } = await clientSupabase()
    .from(TABLE_INV)
    .select("*")
    .eq("client_id", clientId)
    .order("date_inventaire", { ascending: false })
    .limit(50);
  if (error) echecLecture("inventaires-client/liste", error);
  return (data ?? []) as InventaireClient[];
}

export async function lireInventaireClient(
  inventaireId: string,
): Promise<{ inventaire: InventaireClient; lignes: LigneInventaireClient[] } | null> {
  const { data: inv, error: errInv } = await clientSupabase()
    .from(TABLE_INV)
    .select("*")
    .eq("id", inventaireId)
    .maybeSingle();
  if (errInv || !inv) return null;

  const { data: lignes, error: errLignes } = await clientSupabase()
    .from(TABLE_LIGNES)
    .select("*")
    .eq("inventaire_id", inventaireId);
  if (errLignes) echecLecture("inventaires-client/lignes", errLignes);

  return {
    inventaire: inv as InventaireClient,
    lignes: (lignes ?? []) as LigneInventaireClient[],
  };
}

/**
 * Valide un inventaire client : crée l'inventaire, ses lignes, et les
 * mouvements de consommation/reprise correspondants (transactionnel côté SQL).
 */
export async function validerInventaireClient(
  clientId: string,
  comptes: { produit_id: string; quantite_theorique: number; quantite_comptee: number }[],
  note: string | null,
): Promise<{ id: string } | { erreur: string }> {
  const { data, error } = await clientSupabase().rpc("valider_inventaire_client", {
    p_client_id: clientId,
    p_note: note,
    p_lignes: comptes,
  });
  if (error) return { erreur: error.message };
  return { id: data as string };
}