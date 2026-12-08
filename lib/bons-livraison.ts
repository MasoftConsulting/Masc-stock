import "server-only";
import { clientSupabase, tablesPartagees } from "./supabase";
import type { BonLivraison, BonLivraisonAvecDetails, Equipement } from "./types-stock";
import { BUCKET_SCANS_BL } from "./scan-bl";

const TABLE_BL = "bons_livraison";
const TABLE_LIGNES = "bons_livraison_lignes";

/* ---------------------------------------------------------------- lecture */

async function chargerNomsClients(bls: BonLivraison[]): Promise<Map<string, string>> {
  const idsClients = [...new Set(bls.map((b) => b.client_id))];
  const nomsClients = new Map<string, string>();
  if (idsClients.length === 0) return nomsClients;

  const clients = await tablesPartagees().from("clients").select("id, nom").in("id", idsClients);
  if (clients.error) console.error("[bl] chargerNomsClients", clients.error.message);
  for (const c of clients.data ?? []) nomsClients.set(c.id, c.nom);
  return nomsClients;
}

/** Liste les BL actifs (non archivés). */
export async function listerBonsLivraison(): Promise<(BonLivraison & { client_nom: string })[]> {
  const { data, error } = await clientSupabase()
    .from(TABLE_BL)
    .select("*")
    .is("archive_le", null)
    .order("date_livraison", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[bl] listerBonsLivraison", error.message);
    return [];
  }

  const bons = (data ?? []) as BonLivraison[];
  const nomsClients = await chargerNomsClients(bons);

  return bons.map((b) => ({
    ...b,
    client_nom: nomsClients.get(b.client_id) ?? "Client supprimé",
  }));
}

/** Liste les BL archivés. */
export async function listerBonsLivraisonArchives(): Promise<(BonLivraison & { client_nom: string })[]> {
  const { data, error } = await clientSupabase()
    .from(TABLE_BL)
    .select("*")
    .not("archive_le", "is", null)
    .order("archive_le", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[bl] listerBonsLivraisonArchives", error.message);
    return [];
  }

  const bons = (data ?? []) as BonLivraison[];
  const nomsClients = await chargerNomsClients(bons);

  return bons.map((b) => ({
    ...b,
    client_nom: nomsClients.get(b.client_id) ?? "Client supprimé",
  }));
}

/** Compte les BL archivés (pour badge sur l'onglet). */
export async function compterBonsLivraisonArchives(): Promise<number> {
  const { count, error } = await clientSupabase()
    .from(TABLE_BL)
    .select("*", { count: "exact", head: true })
    .not("archive_le", "is", null);
  if (error) {
    console.error("[bl] compterBonsLivraisonArchives", error.message);
    return 0;
  }
  return count ?? 0;
}

/** Lit un BL (actif ou archivé). */
export async function lireBonLivraison(id: string): Promise<BonLivraisonAvecDetails | null> {
  const { data: bl, error: errBl } = await clientSupabase()
    .from(TABLE_BL)
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (errBl || !bl) {
    if (errBl) console.error("[bl] lireBonLivraison", errBl.message);
    return null;
  }

  const [lignesRes, clientRes, equipementsRes] = await Promise.all([
    clientSupabase()
      .from(TABLE_LIGNES)
      .select("*, produits (reference, nom, categorie_id, description, compatibilite, categories (nom)), machines!bons_livraison_lignes_machine_id_fkey (numero_serie)")
      .eq("bl_id", id),
    tablesPartagees()
      .from("clients")
      .select("nom, adresse")
      .eq("id", bl.client_id)
      .maybeSingle(),
    tablesPartagees()
      .from("equipements")
      .select("*")
      .eq("client_id", bl.client_id),
  ]);

  if (clientRes.error) console.error("[bl] lireBonLivraison - client", clientRes.error.message);

  if (lignesRes.error) {
    console.error("[bl] lireBonLivraison - lignes", lignesRes.error.message);
    return null;
  }

  type LigneBrute = typeof lignesRes.data[number] & {
    produits: {
      reference: string;
      nom: string;
      description: string | null;
      compatibilite: string | null;
      categories: { nom: string } | null;
    } | null;
    machines: { numero_serie: string } | null;
  };

  const lignesFormatees = (lignesRes.data as unknown as LigneBrute[]).map((l) => ({
    ...l,
    produit_reference: l.produits?.reference ?? "—",
    produit_nom: l.produits?.nom ?? "Produit supprimé",
    produit_type: l.produits?.categories?.nom ?? l.produits?.description ?? "Générique",
    produit_compatibilite: l.produits?.compatibilite ?? null,
    numero_serie: l.machines?.numero_serie ?? null,
  }));

  const client = clientRes.data as { nom: string; adresse: string | null } | null;

  return {
    ...(bl as BonLivraison),
    client_nom: client?.nom ?? "Client inconnu",
    client_adresse: client?.adresse ?? "",
    client_equipements: (equipementsRes.data ?? []) as Equipement[],
    lignes: lignesFormatees,
  } as BonLivraisonAvecDetails;
}
/* ------------------------------------------------------------------- scan */

/** Télécharge le scan d'un BL depuis le bucket privé (null si absent). */
export async function lireScanBL(
  id: string,
): Promise<{ fichier: Blob; nom: string; type: string } | null> {
  const { data: bl, error } = await clientSupabase()
    .from(TABLE_BL)
    .select("scan_chemin, scan_nom, scan_type")
    .eq("id", id)
    .maybeSingle();

  if (error) console.error("[bl] lireScanBL", error.message);
  if (!bl?.scan_chemin) return null;

  const { data: fichier, error: errDl } = await clientSupabase()
    .storage.from(BUCKET_SCANS_BL)
    .download(bl.scan_chemin);

  if (errDl || !fichier) {
    console.error("[bl] lireScanBL - téléchargement", errDl?.message);
    return null;
  }

  return {
    fichier,
    nom: bl.scan_nom ?? "scan-bl",
    type: bl.scan_type ?? fichier.type ?? "application/octet-stream",
  };
}
