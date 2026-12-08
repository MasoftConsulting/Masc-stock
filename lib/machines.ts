import "server-only";
import { clientSupabase, echecLecture, tablesPartagees } from "./supabase";
import type { Machine, MachineAvecDetails } from "./types-stock";

const TABLE = "machines";

/** Toutes les machines suivies par numéro de série, avec produit, client et BL. */
export async function listerMachines(): Promise<MachineAvecDetails[]> {
  const { data, error } = await clientSupabase()
    .from(TABLE)
    .select("*, produits!machines_produit_id_fkey (reference, nom), bons_livraison!machines_bl_id_fkey (numero)")
    .order("statut")
    .order("numero_serie");
  if (error) echecLecture("machines", error);

  type Ligne = Machine & {
    produits: { reference: string; nom: string } | null;
    bons_livraison: { numero: string } | null;
  };
  const lignes = (data ?? []) as Ligne[];

  const idsClients = [...new Set(lignes.flatMap((l) => (l.client_id ? [l.client_id] : [])))];
  const noms = new Map<string, string>();
  if (idsClients.length > 0) {
    const clients = await tablesPartagees().from("clients").select("id, nom").in("id", idsClients);
    if (clients.error) echecLecture("machines/clients", clients.error);
    for (const c of clients.data) noms.set(c.id, c.nom);
  }

  return lignes.map(({ produits, bons_livraison, ...m }) => ({
    ...m,
    produit_reference: produits?.reference ?? "—",
    produit_nom: produits?.nom ?? "Produit supprimé",
    client_nom: m.client_id ? (noms.get(m.client_id) ?? null) : null,
    bl_numero: bons_livraison?.numero ?? null,
  }));
}

/**
 * Machines proposées dans un formulaire de BL : celles en stock, plus celles
 * déjà livrées par ce BL (modification).
 */
export async function listerMachinesPourBL(blId?: string): Promise<Machine[]> {
  // blId finit dans un filtre PostgREST : on n'accepte qu'un uuid.
  const idValide = blId && /^[0-9a-f-]{36}$/i.test(blId) ? blId : undefined;
  let requete = clientSupabase().from(TABLE).select("*").order("numero_serie");
  requete = idValide
    ? requete.or(`statut.eq.en_stock,bl_id.eq.${idValide}`)
    : requete.eq("statut", "en_stock");

  const { data, error } = await requete;
  if (error) echecLecture("machines/bl", error);
  return (data ?? []) as Machine[];
}
