/**
 * Deux stocks séparés : les consommables / imprimantes (livrés aux clients)
 * et les fournitures internes de MA SOFT (gourdes, badges…).
 * Les pages Produits, Mouvements et Inventaire filtrent par `?stock=interne`.
 */

export type VueStock = "clients" | "interne";

export function lireVueStock(valeur: string | string[] | undefined): VueStock {
  return valeur === "interne" ? "interne" : "clients";
}

/** Garde les produits de la vue demandée. */
export function filtrerParVue<T extends { interne: boolean }>(produits: T[], vue: VueStock): T[] {
  return produits.filter((p) => p.interne === (vue === "interne"));
}
