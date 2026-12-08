"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { lireSession } from "@/lib/session";
import { clientSupabase } from "@/lib/supabase";
import { enregistrerJournal } from "@/lib/journal";
import { BUCKET_SCANS_BL, TAILLE_MAX_SCAN, TYPES_SCAN } from "@/lib/scan-bl";

export type EtatBL = { erreur?: string; token?: string; message?: string };

/** Date de livraison du formulaire (AAAA-MM-JJ), jamais dans le futur. */
function lireDateLivraison(formData: FormData): string | null {
  const valeur = String(formData.get("date_livraison") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valeur) || Number.isNaN(Date.parse(valeur))) return null;
  // La base refuse aussi une date future (fuseau du serveur de base).
  const demain = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
  return valeur < demain ? valeur : null;
}

export async function creerBLAction(
  _etat: EtatBL,
  formData: FormData,
): Promise<EtatBL> {
  const session = await lireSession();
  if (!session) return { erreur: "Non autorisé." };

  const supabase = clientSupabase();
  const clientId = String(formData.get("client_id") ?? "");
  if (!clientId) return { erreur: "Sélectionnez un client." };

  const contactNoms = String(formData.get("contact_noms") ?? "").trim() || null;
  const contactDetails = String(formData.get("contact_details") ?? "").trim() || null;
  const emisPar = String(formData.get("emis_par") ?? "").trim() || "MA SOFT";
  const signature = String(formData.get("signature_client") ?? "") || null;
  const numeroPapier = String(formData.get("numero_papier") ?? "").trim() || null;
  const dateLivraison = lireDateLivraison(formData);
  if (!dateLivraison) return { erreur: "Date de livraison invalide ou dans le futur." };

  let lignes: { produit_id: string; quantite: number }[] = [];
  try {
    lignes = JSON.parse(String(formData.get("lignes_json") ?? "[]"));
  } catch {
    return { erreur: "Format des lignes invalide." };
  }
  if (lignes.length === 0) {
    return { erreur: "Ajoutez au moins un produit au bon de livraison." };
  }

  const { data: blId, error } = await supabase.rpc("creer_bl_complet", {
    p_client_id: clientId,
    p_contact_noms: contactNoms,
    p_contact_details: contactDetails,
    p_emis_par: emisPar,
    p_signature: signature,
    p_lignes: lignes,
    p_date_livraison: dateLivraison,
    p_numero_papier: numeroPapier,
  });
  if (error) {
    console.error("[bl] creerBLAction", error.message);
    return { erreur: "Erreur lors de la création : " + error.message };
  }

  const { data: blInfo } = await supabase
    .from("bons_livraison").select("numero").eq("id", blId).maybeSingle();

  await enregistrerJournal({
    action: "bl.creation",
    table_cible: "bons_livraison",
    ligne_id: blId as string,
    details: { numero: blInfo?.numero ?? null, nb_lignes: lignes.length },
  });

  revalidatePath("/livraisons");
  revalidatePath("/mouvements");
  revalidatePath("/produits");
  revalidatePath("/");
  revalidatePath("/journal");

  redirect(`/impression/bl/${blId}`);
}

/** Archive un BL : stock remis, données conservées pour audit. */
export async function archiverBLAction(formData: FormData) {
  const session = await lireSession();
  if (!session) redirect("/connexion");

  const id = String(formData.get("id") ?? "");
  const motif = String(formData.get("motif") ?? "").trim() || null;
  if (!id) redirect("/livraisons");

  const supabase = clientSupabase();

  const { data: blInfo } = await supabase
    .from("bons_livraison").select("numero").eq("id", id).maybeSingle();

  const { error } = await supabase.rpc("archiver_bl_complet", {
    p_bl_id: id,
    p_motif: motif,
  });

  if (error) {
    console.error("[bl] archiverBLAction", error.message);
    redirect(`/livraisons?erreur=${encodeURIComponent(error.message)}`);
  }

  await enregistrerJournal({
    action: "bl.archivage",
    table_cible: "bons_livraison",
    ligne_id: id,
    details: { numero: blInfo?.numero ?? null, motif },
  });

  revalidatePath("/livraisons");
  revalidatePath("/mouvements");
  revalidatePath("/produits");
  revalidatePath("/");
  revalidatePath("/journal");

  redirect("/livraisons?archive=1");
}

/** Restaure un BL archivé : stock re-déduit, BL de retour dans les actifs. */
export async function restaurerBLAction(formData: FormData) {
  const session = await lireSession();
  if (!session) redirect("/connexion");

  const id = String(formData.get("id") ?? "");
  if (!id) redirect("/livraisons");

  const supabase = clientSupabase();

  const { data: blInfo } = await supabase
    .from("bons_livraison").select("numero").eq("id", id).maybeSingle();

  const { error } = await supabase.rpc("restaurer_bl_complet", { p_bl_id: id });

  if (error) {
    console.error("[bl] restaurerBLAction", error.message);
    redirect(`/livraisons?erreur=${encodeURIComponent(error.message)}`);
  }

  await enregistrerJournal({
    action: "bl.restauration",
    table_cible: "bons_livraison",
    ligne_id: id,
    details: { numero: blInfo?.numero ?? null },
  });

  revalidatePath("/livraisons");
  revalidatePath("/mouvements");
  revalidatePath("/produits");
  revalidatePath("/");
  revalidatePath("/journal");

  redirect("/livraisons?restaure=1");
}

export async function modifierBLAction(
  _etat: EtatBL,
  formData: FormData,
): Promise<EtatBL> {
  const session = await lireSession();
  if (!session) return { erreur: "Non autorisé." };

  const supabase = clientSupabase();
  const id = String(formData.get("id") ?? "");
  if (!id) return { erreur: "BL introuvable." };

  const clientId = String(formData.get("client_id") ?? "");
  if (!clientId) return { erreur: "Sélectionnez un client." };

  const contactNoms = String(formData.get("contact_noms") ?? "").trim() || null;
  const contactDetails = String(formData.get("contact_details") ?? "").trim() || null;
  const emisPar = String(formData.get("emis_par") ?? "").trim() || "MA SOFT";
  const signature = String(formData.get("signature_client") ?? "") || null;
  const numeroPapier = String(formData.get("numero_papier") ?? "").trim() || null;
  const dateLivraison = lireDateLivraison(formData);
  if (!dateLivraison) return { erreur: "Date de livraison invalide ou dans le futur." };

  let lignes: { produit_id: string; quantite: number }[] = [];
  try {
    lignes = JSON.parse(String(formData.get("lignes_json") ?? "[]"));
  } catch {
    return { erreur: "Format des lignes invalide." };
  }
  if (lignes.length === 0) {
    return { erreur: "Ajoutez au moins un produit au bon de livraison." };
  }

  const { data: blInfo } = await supabase
    .from("bons_livraison").select("numero, scan_chemin").eq("id", id).maybeSingle();

  // Un BL dont le scan signé est joint est figé : le scan fait foi.
  if (blInfo?.scan_chemin) {
    return { erreur: "Ce BL a déjà son scan signé : il n'est plus modifiable." };
  }

  const { error } = await supabase.rpc("modifier_bl_complet", {
    p_bl_id: id,
    p_client_id: clientId,
    p_contact_noms: contactNoms,
    p_contact_details: contactDetails,
    p_emis_par: emisPar,
    p_signature: signature,
    p_lignes: lignes,
    p_date_livraison: dateLivraison,
    p_numero_papier: numeroPapier,
  });
  if (error) {
    console.error("[bl] modifierBLAction", error.message);
    return { erreur: "Erreur lors de la modification : " + error.message };
  }

  await enregistrerJournal({
    action: "bl.modification",
    table_cible: "bons_livraison",
    ligne_id: id,
    details: { numero: blInfo?.numero ?? null, nb_lignes: lignes.length },
  });

  revalidatePath("/livraisons");
  revalidatePath("/mouvements");
  revalidatePath("/produits");
  revalidatePath("/");
  revalidatePath("/journal");

  redirect(`/impression/bl/${id}`);
}

/**
 * Joint (ou remplace) le scan du BL imprimé et signé.
 * Dès qu'un scan est joint, le BL n'est plus réimprimable ni modifiable.
 */
export async function joindreScanBLAction(
  _etat: EtatBL,
  formData: FormData,
): Promise<EtatBL> {
  const session = await lireSession();
  if (!session) return { erreur: "Session expirée : reconnectez-vous." };

  const id = String(formData.get("id") ?? "");
  const fichier = formData.get("scan");
  if (!id) return { erreur: "BL introuvable." };
  if (!(fichier instanceof File) || fichier.size === 0) {
    return { erreur: "Choisissez le fichier scanné du BL." };
  }
  if (fichier.size > TAILLE_MAX_SCAN) {
    return { erreur: "Fichier trop lourd (8 Mo maximum)." };
  }
  const extension = TYPES_SCAN[fichier.type];
  if (!extension) {
    return { erreur: "Format non accepté : PDF, JPG, PNG ou WEBP uniquement." };
  }

  const supabase = clientSupabase();
  const { data: bl, error: errBl } = await supabase
    .from("bons_livraison")
    .select("numero, scan_chemin")
    .eq("id", id)
    .maybeSingle();
  if (errBl || !bl) return { erreur: "BL introuvable." };

  const chemin = `${id}/${Date.now()}.${extension}`;
  const { error: errUp } = await supabase.storage
    .from(BUCKET_SCANS_BL)
    .upload(chemin, fichier, { contentType: fichier.type, upsert: false });
  if (errUp) {
    console.error("[bl] joindreScanBLAction - upload", errUp.message);
    return { erreur: "Échec de l'envoi du scan : " + errUp.message };
  }

  const { error: errMaj } = await supabase
    .from("bons_livraison")
    .update({
      scan_chemin: chemin,
      scan_nom: `${bl.numero}-signe.${extension}`,
      scan_type: fichier.type,
      scan_joint_le: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (errMaj) {
    console.error("[bl] joindreScanBLAction - maj", errMaj.message);
    await supabase.storage.from(BUCKET_SCANS_BL).remove([chemin]);
    return { erreur: "Échec de l'enregistrement du scan : " + errMaj.message };
  }

  // Remplacement : l'ancien fichier n'est plus référencé.
  if (bl.scan_chemin) {
    await supabase.storage.from(BUCKET_SCANS_BL).remove([bl.scan_chemin]);
  }

  await enregistrerJournal({
    action: bl.scan_chemin ? "bl.scan_remplacement" : "bl.scan",
    table_cible: "bons_livraison",
    ligne_id: id,
    details: { numero: bl.numero, taille: fichier.size, type: fichier.type },
  });

  revalidatePath("/livraisons");
  revalidatePath(`/livraisons/${id}`);
  revalidatePath(`/impression/bl/${id}`);
  revalidatePath("/journal");

  return {
    token: String(Date.now()),
    message: bl.scan_chemin ? "Scan remplacé." : "Scan joint : le BL est verrouillé.",
  };
}
