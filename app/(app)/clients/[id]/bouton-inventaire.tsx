"use client";

import { useState } from "react";
import type { SoldeClientProduit } from "@/lib/types-stock";
import { FormulaireInventaire } from "./formulaire-inventaire";

export function BoutonInventaire({
  clientId,
  clientNom,
  soldes,
}: {
  clientId: string;
  clientNom: string;
  soldes: SoldeClientProduit[];
}) {
  const [ouvert, setOuvert] = useState(false);
  const aDesProduits = soldes.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        disabled={!aDesProduits}
        className="rounded-full bg-ink px-4 py-2 text-[0.82rem] font-medium text-white hover:bg-navy-deep disabled:opacity-40 disabled:cursor-not-allowed"
        title={aDesProduits ? "" : "Aucun consommable en solde chez ce client"}
      >
        + Inventaire
      </button>

      {ouvert && (
        <FormulaireInventaire
          clientId={clientId}
          clientNom={clientNom}
          soldes={soldes}
          onFermer={() => setOuvert(false)}
        />
      )}
    </>
  );
}