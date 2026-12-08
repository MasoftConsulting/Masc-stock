import "server-only";
import { clientSupabase, echecLecture } from "./supabase";
import { listerProduitsComplet } from "./produits";
import { listerMouvements } from "./mouvements";
import { listerClientsAvecResume } from "./clients";
import { lirePeriode, type Periode } from "./periode";
import {
  statutStock,
  type ClientAvecResume,
  type MouvementAvecDetails,
  type ProduitAvecStock,
  type TypeMouvement,
} from "./types-stock";

export type ActiviteType = { nb_mouvements: number; unites: number };

/**
 * Types de mouvement qui affectent **ton** stock (MA SOFT).
 * Exclut `consommation` et `reprise`, qui concernent le stock chez le client.
 */
type TypeMouvementStock = Extract<TypeMouvement, "entree" | "sortie" | "ajustement">;

export type TableauDeBord = {
  periode: Periode;
  produits: {
    /** Nombre total d'unités en stock, tous produits actifs confondus. */
    unites: number;
    bas: number;
    rupture: number;
  };
  /** Produits actifs en rupture puis sous le seuil, les plus critiques d'abord. */
  alertes: ProduitAvecStock[];
  activite: Record<TypeMouvementStock, ActiviteType>;
  meilleursClients: ClientAvecResume[];
  derniersMouvements: MouvementAvecDetails[];
};

const VIDE: ActiviteType = { nb_mouvements: 0, unites: 0 };

async function syntheseMouvements(
  periode: Periode,
): Promise<Record<TypeMouvementStock, ActiviteType>> {
  const { data, error } = await clientSupabase().rpc("synthese_mouvements", {
    p_du: periode.du,
    p_au: periode.au,
  });
  if (error) echecLecture("tableau-de-bord/mouvements", error);

  const activite: Record<TypeMouvementStock, ActiviteType> = {
    entree: VIDE,
    sortie: VIDE,
    ajustement: VIDE,
  };

  for (const l of data as ({ type: TypeMouvement } & ActiviteType)[]) {
    // On ignore les mouvements liés au stock client (consommation / reprise)
    if (l.type === "entree" || l.type === "sortie" || l.type === "ajustement") {
      activite[l.type] = { nb_mouvements: l.nb_mouvements, unites: l.unites };
    }
  }

  return activite;
}

export async function lireTableauDeBord(): Promise<TableauDeBord> {
  const periode = lirePeriode({}, "mois");

  const [produits, activite, clients, derniersMouvements] = await Promise.all([
    listerProduitsComplet(),
    syntheseMouvements(periode),
    listerClientsAvecResume(periode),
    listerMouvements({ limite: 6, interne: false }),
  ]);

  // Les fournitures internes (gourdes, badges…) ont leur propre onglet.
  const actifs = produits.filter((p) => p.actif && !p.interne);
  const statut = (p: ProduitAvecStock) => statutStock(p.quantite, p.seuil_alerte);

  const alertes = actifs
    .filter((p) => statut(p) !== "ok")
    .sort(
      (a, b) =>
        Number(statut(a) !== "rupture") - Number(statut(b) !== "rupture") ||
        a.quantite - a.seuil_alerte - (b.quantite - b.seuil_alerte),
    );

  return {
    periode,
    produits: {
      unites: actifs.reduce((s, p) => s + p.quantite, 0),
      bas: alertes.filter((p) => statut(p) === "bas").length,
      rupture: alertes.filter((p) => statut(p) === "rupture").length,
    },
    alertes,
    activite,
    meilleursClients: clients
      .filter((c) => c.unites > 0)
      .sort((a, b) => b.unites - a.unites)
      .slice(0, 5),
    derniersMouvements,
  };
}