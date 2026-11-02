"use client";

import { useActionState, useEffect, useState } from "react";
import type { SoldeClientProduit } from "@/lib/types-stock";
import {
  validerInventaireClientAction,
  type EtatInventaireClient,
} from "./inventaire-actions";

export function FormulaireInventaire({
  clientId,
  clientNom,
  soldes,
  onFermer,
}: {
  clientId: string;
  clientNom: string;
  soldes: SoldeClientProduit[];
  onFermer: () => void;
}) {
  const [etat, action, enCours] = useActionState<EtatInventaireClient, FormData>(
    validerInventaireClientAction,
    {},
  );

  const [comptes, setComptes] = useState<Record<string, number>>(() =>
    Object.fromEntries(soldes.map((s) => [s.produit_id, s.solde])),
  );

  // Fermer + recharger quand succès
  useEffect(() => {
    if (etat.succes) {
      onFermer();
      window.location.reload();
    }
  }, [etat.succes, onFermer]);

  const lignes = soldes.map((s) => {
    const compte = comptes[s.produit_id] ?? 0;
    return { ...s, compte, ecart: compte - s.solde };
  });

  const lignesJson = JSON.stringify(
    lignes.map((l) => ({
      produit_id: l.produit_id,
      quantite_theorique: l.solde,
      quantite_comptee: l.compte,
    })),
  );

  const nbEcarts = lignes.filter((l) => l.ecart !== 0).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-sm p-4">
      <form
        action={action}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-3xl bg-white p-6 shadow-2xl"
      >
        <input type="hidden" name="client_id" value={clientId} />
        <input type="hidden" name="lignes_json" value={lignesJson} />

        <div className="mb-4">
          <h2 className="font-display text-[1.3rem] font-semibold">
            Inventaire chez {clientNom}
          </h2>
          <p className="mt-1 text-[0.82rem] text-ink-faint">
            Saisissez les quantités comptées. L'écart est calculé automatiquement.
            {nbEcarts > 0 && (
              <span className="ml-1 font-medium text-amber">
                {nbEcarts} écart{nbEcarts > 1 ? "s" : ""} détecté{nbEcarts > 1 ? "s" : ""}.
              </span>
            )}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto rounded-2xl border border-hairline">
          <table className="w-full text-left text-[0.82rem]">
            <thead className="sticky top-0 bg-surface text-[0.72rem] uppercase tracking-widest text-ink-faint">
              <tr>
                <th className="px-3 py-2">Produit</th>
                <th className="px-3 py-2 text-right">Théorique</th>
                <th className="px-3 py-2 text-center">Compté</th>
                <th className="px-3 py-2 text-right">Écart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {lignes.map((l) => {
                const ecartTon =
                  l.ecart === 0
                    ? "text-ink-faint"
                    : l.ecart < 0
                      ? "text-amber"
                      : "text-jade";
                return (
                  <tr key={l.produit_id}>
                    <td className="px-3 py-2">
                      <p className="font-mono text-[0.75rem] text-brand">{l.reference}</p>
                      <p>{l.nom}</p>
                    </td>
                    <td className="px-3 py-2 text-right font-display text-[0.95rem]">
                      {l.solde}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        value={l.compte}
                        onChange={(e) =>
                          setComptes((p) => ({
                            ...p,
                            [l.produit_id]: Number(e.target.value),
                          }))
                        }
                        className="champ w-20 py-1 text-center font-mono"
                      />
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold ${ecartTon}`}
                    >
                      {l.ecart > 0 ? "+" : ""}
                      {l.ecart}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4">
          <label className="block">
            <span className="etiquette">Note (optionnel)</span>
            <input
              name="note"
              className="champ"
              placeholder="Ex. comptage du 02/11"
            />
          </label>
        </div>

        {etat.erreur && (
          <p className="mt-3 rounded-2xl bg-rouille/10 px-4 py-2 text-[0.8rem] text-rouille">
            {etat.erreur}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onFermer}
            disabled={enCours}
            className="rounded-full bg-ink/5 px-5 py-2.5 text-[0.85rem] font-medium text-ink hover:bg-ink/10 disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={enCours}
            className="rounded-full bg-ink px-6 py-2.5 text-[0.85rem] font-medium text-white hover:bg-navy-deep disabled:opacity-50"
          >
            {enCours ? "Validation…" : "Valider l'inventaire"}
          </button>
        </div>
      </form>
    </div>
  );
}