"use client";

import Link from "next/link";
import type { DetailProduitClient, ProduitAvecClients } from "@/lib/types-stock";

export function DetailClients({
  produit,
  details,
}: {
  produit: ProduitAvecClients;
  details: DetailProduitClient[];
}) {
  if (details.length === 0) {
    return (
      <div className="rounded-xl bg-surface/60 px-4 py-4 text-[0.85rem] text-ink-faint">
        Aucun client concerné par ce produit. Ajoutez des équipements compatibles
        aux clients ou livrez-leur ce produit.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-hairline bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2.5">
        <p className="text-[0.85rem] font-medium">
          Détail par client
          <span className="ml-2 font-normal text-ink-faint">
            {details.length} client{details.length > 1 ? "s" : ""} concerné{details.length > 1 ? "s" : ""}
          </span>
        </p>
        <p className="text-[0.75rem] text-ink-faint">
          Stock MA SOFT : <span className="font-mono font-semibold text-ink">{produit.quantite}</span>{" "}
          · Compatibilité : <span className="font-mono">{produit.compatibilite ?? "—"}</span>
        </p>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[0.82rem]">
          <thead>
            <tr className="text-[0.72rem] uppercase tracking-widest text-ink-faint">
              <th className="px-4 py-2 font-medium">Client</th>
              <th className="px-4 py-2 font-medium">Machines compatibles</th>
              <th className="px-4 py-2 text-right font-medium">Livré</th>
              <th className="px-4 py-2 text-right font-medium">Consommé</th>
              <th className="px-4 py-2 text-right font-medium">Chez client</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {details.map((d) => {
              const chezClientTon =
                d.chez_client === 0
                  ? "text-ink-faint"
                  : d.chez_client > 0
                    ? "text-ink"
                    : "text-rouille";
              return (
                <tr key={d.client_id} className="hover:bg-white/50">
                  <td className="px-4 py-2.5 font-medium">{d.client_nom}</td>
                  <td className="px-4 py-2.5 font-mono text-[0.78rem] text-ink-soft">
                    {d.machines || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">{d.livre}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-ink-soft">
                    {d.consomme}
                  </td>
                  <td className={`px-4 py-2.5 text-right font-mono font-semibold ${chezClientTon}`}>
                    {d.chez_client}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link
                      href={`/clients/${d.client_id}`}
                      className="rounded-full px-3 py-1 text-[0.78rem] text-ink-soft hover:bg-ink/5 hover:text-ink"
                    >
                      Fiche client
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}