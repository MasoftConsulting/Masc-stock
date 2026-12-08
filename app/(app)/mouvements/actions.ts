"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionFormulaire, type EtatAction } from "@/lib/action";
import { champ } from "@/lib/champs";
import { clientSupabase } from "@/lib/supabase";
import { enregistrerJournal } from "@/lib/journal";
import {
  creerMouvement,
  validerInventaire,
  annulerMouvement,
} from "@/lib/mouvements";

export type EtatMouvement = EtatAction;

function revaliderStock() {
  revalidatePath("/mouvements");
  revalidatePath("/produits");
  revalidatePath("/");
  revalidatePath("/clients", "layout");
  revalidatePath("/journal");
}

const champsCommuns = {
  produit_id: z.uuid({ error: "Sélectionnez un produit." }),
  quantite: champ.entierStrictementPositif("La quantité doit être un entier supérieur à 0."),
  date_mouvement: champ.date,
  note: champ.texteOptionnel,
};

async function infoProduit(produitId: string): Promise<{ reference: string; nom: string } | null> {
  const { data } = await clientSupabase()
    .from("produits")
    .select("reference, nom")
    .eq("id", produitId)
    .maybeSingle();
  return data ?? null;
}

/** Numéros de série saisis un par ligne (ou séparés par , ;). */
function lireNumerosSerie(texte: string | null): string[] {
  return (texte ?? "")
    .split(/[\r\n,;]+/)
    .map((n) => n.trim())
    .filter(Boolean);
}

export const creerEntreeAction = actionFormulaire(
  z.object({
    ...champsCommuns,
    fournisseur: champ.texteOptionnel,
    numeros_serie: champ.texteOptionnel,
  }),
  async ({ numeros_serie, ...d }) => {
    const { data: suivi } = await clientSupabase()
      .from("produits")
      .select("suivi_serie")
      .eq("id", d.produit_id)
      .maybeSingle();

    if (suivi?.suivi_serie) {
      const numeros = lireNumerosSerie(numeros_serie);
      if (numeros.length === 0) return { erreur: "Saisissez le numéro de série de chaque machine." };

      const { data: mouvementId, error } = await clientSupabase().rpc("entree_machines", {
        p_produit_id: d.produit_id,
        p_numeros: numeros,
        p_date: d.date_mouvement,
        p_fournisseur: d.fournisseur,
        p_note: d.note,
      });
      if (error) return { erreur: error.message };

      const produit = await infoProduit(d.produit_id);
      await enregistrerJournal({
        action: "machine.entree",
        table_cible: "mouvements",
        ligne_id: mouvementId as string,
        details: {
          reference: produit?.reference ?? null,
          nom: produit?.nom ?? null,
          quantite: numeros.length,
          numeros_serie: numeros,
          fournisseur: d.fournisseur,
        },
      });

      revaliderStock();
      revalidatePath("/machines");
      return {
        token: String(mouvementId),
        message: `Entrée enregistrée : ${numeros.length} machine${numeros.length > 1 ? "s" : ""}.`,
      };
    }

    const resultat = await creerMouvement({
      ...d,
      type: "entree",
      client_id: null,
    });
    if ("erreur" in resultat) return { erreur: resultat.erreur };

    const produit = await infoProduit(d.produit_id);

    await enregistrerJournal({
      action: "mouvement.entree",
      table_cible: "mouvements",
      ligne_id: resultat.mouvement.id,
      details: {
        reference: produit?.reference ?? null,
        nom: produit?.nom ?? null,
        quantite: d.quantite,
        fournisseur: d.fournisseur,
      },
    });

    revaliderStock();
    return {
      token: resultat.mouvement.id,
      message: `Entrée enregistrée : +${d.quantite}.`,
    };
  },
);

export const creerSortieAction = actionFormulaire(
  z.object({
    ...champsCommuns,
    client_id: z.uuid({ error: "Sélectionnez un client." }),
  }),
  async (d) => {
    const resultat = await creerMouvement({
      ...d,
      type: "sortie",
      fournisseur: null,
    });
    if ("erreur" in resultat) return { erreur: resultat.erreur };

    const produit = await infoProduit(d.produit_id);

    await enregistrerJournal({
      action: "mouvement.sortie",
      table_cible: "mouvements",
      ligne_id: resultat.mouvement.id,
      details: {
        reference: produit?.reference ?? null,
        nom: produit?.nom ?? null,
        quantite: d.quantite,
        client_id: d.client_id,
      },
    });

    revaliderStock();
    return {
      token: resultat.mouvement.id,
      message: `Sortie enregistrée : −${d.quantite}.`,
    };
  },
);

const PREFIXE_COMPTE = "compte_";

const schemaInventaire = z
  .record(z.string(), z.unknown())
  .transform((champs) => ({
    note: typeof champs.note === "string" ? champs.note.trim() || null : null,
    comptes: Object.entries(champs)
      .filter(([cle, valeur]) => cle.startsWith(PREFIXE_COMPTE) && String(valeur).trim() !== "")
      .map(([cle, valeur]) => ({
        produit_id: cle.slice(PREFIXE_COMPTE.length),
        compte: valeur,
      })),
  }))
  .pipe(
    z.object({
      note: z.string().nullable(),
      comptes: z
        .array(
          z.object({
            produit_id: champ.id,
            compte: champ.entierPositifOuNul(
              "Les quantités comptées doivent être des entiers positifs.",
            ),
          }),
        )
        .min(1, { error: "Aucune quantité saisie." }),
    }),
  );

export const validerInventaireAction = actionFormulaire(
  schemaInventaire,
  async ({ comptes, note }) => {
    const resultat = await validerInventaire(comptes, note);
    if ("erreur" in resultat) return { erreur: resultat.erreur };
    if (resultat.nombre === 0) {
      return { erreur: "Aucun écart avec le stock actuel — rien à ajuster." };
    }

    await enregistrerJournal({
      action: "mouvement.inventaire",
      table_cible: "mouvements",
      ligne_id: null,
      details: { nb_ecarts: resultat.nombre, note },
    });

    revaliderStock();
    revalidatePath("/mouvements/inventaire");
    redirect(`/mouvements?inventaire=${resultat.nombre}`);
  },
);

export const annulerMouvementAction = actionFormulaire(
  z.object({
    id: champ.id,
    motif: champ.texte("Indiquez le motif de l'annulation."),
  }),
  async ({ id, motif }) => {
    const resultat = await annulerMouvement(id, motif);
    if (resultat.erreur) return { erreur: resultat.erreur };

    await enregistrerJournal({
      action: "mouvement.annulation",
      table_cible: "mouvements",
      ligne_id: id,
      details: { motif },
    });

    revaliderStock();
    return { token: `${id}-annule`, message: "Mouvement annulé." };
  },
);