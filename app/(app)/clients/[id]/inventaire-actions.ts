"use server";

import { revalidatePath } from "next/cache";
import { lireSession } from "@/lib/session";
import { validerInventaireClient } from "@/lib/inventaires-client";
import { enregistrerJournal } from "@/lib/journal";

export type EtatInventaireClient = { erreur?: string; succes?: boolean };

export async function validerInventaireClientAction(
  _etat: EtatInventaireClient,
  formData: FormData,
): Promise<EtatInventaireClient> {
  const session = await lireSession();
  if (!session) return { erreur: "Non autorisé." };

  const clientId = String(formData.get("client_id") ?? "");
  const note = String(formData.get("note") ?? "").trim() || null;

  let lignes: { produit_id: string; quantite_theorique: number; quantite_comptee: number }[] = [];
  try {
    lignes = JSON.parse(String(formData.get("lignes_json") ?? "[]"));
  } catch {
    return { erreur: "Format des lignes invalide." };
  }
  if (lignes.length === 0) {
    return { erreur: "Aucune ligne d'inventaire." };
  }

  const resultat = await validerInventaireClient(clientId, lignes, note);
  if ("erreur" in resultat) {
    return { erreur: "Erreur lors de la validation : " + resultat.erreur };
  }

  await enregistrerJournal({
    action: "inventaire_client.creation",
    table_cible: "mouvements",
    ligne_id: resultat.id,
    details: { nb_lignes: lignes.length, note },
  });

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/mouvements");
  revalidatePath("/journal");

  return { succes: true };
}