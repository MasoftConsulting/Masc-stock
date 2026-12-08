import Link from "next/link";
import { Reveler } from "@/components/reveler";
import { CELLULE, Carte, EnTetePage, Indicateur, Tableau, Vide } from "@/components/ui";
import { listerMachines } from "@/lib/machines";
import { formaterDate } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Où se trouve chaque machine suivie par numéro de série. */
export default async function PageMachines({ searchParams }: PageProps<"/machines">) {
  const sp = await searchParams;
  const filtre = sp.statut === "en_stock" || sp.statut === "livree" ? sp.statut : null;

  const toutes = await listerMachines();
  const machines = filtre ? toutes.filter((m) => m.statut === filtre) : toutes;
  const enStock = toutes.filter((m) => m.statut === "en_stock").length;

  const onglets = [
    { href: "/machines", libelle: `Toutes (${toutes.length})`, actif: !filtre },
    { href: "/machines?statut=en_stock", libelle: `En stock (${enStock})`, actif: filtre === "en_stock" },
    {
      href: "/machines?statut=livree",
      libelle: `Chez les clients (${toutes.length - enStock})`,
      actif: filtre === "livree",
    },
  ];

  return (
    <>
      <Reveler>
        <EnTetePage rubrique="Parc" titre="Machines">
          Imprimantes et copieurs suivis par numéro de série : en stock, ou livrés et chez quel
          client. Une machine entre par une entrée de stock (avec ses n° de série) et sort par un
          bon de livraison.
        </EnTetePage>
      </Reveler>

      <Reveler delai={60}>
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <Indicateur libelle="En stock" valeur={enStock} ton="jade" />
          <Indicateur libelle="Chez les clients" valeur={toutes.length - enStock} />
        </div>
      </Reveler>

      <Reveler delai={90}>
        <div className="mt-8 flex flex-wrap gap-2">
          {onglets.map((o) => (
            <Link
              key={o.href}
              href={o.href}
              className={`rounded-full px-5 py-2 text-[0.85rem] font-medium transition-colors ${
                o.actif ? "bg-ink text-white" : "bg-ink/5 text-ink-soft hover:bg-ink/10 hover:text-ink"
              }`}
            >
              {o.libelle}
            </Link>
          ))}
        </div>
      </Reveler>

      <Reveler delai={120}>
        <div className="mt-6">
          {machines.length === 0 ? (
            <Carte>
              <Vide>
                Aucune machine. Cochez « Machine suivie par numéro de série » sur un produit, puis
                faites une entrée de stock avec les n° de série.
              </Vide>
            </Carte>
          ) : (
            <Tableau
              colonnes={[
                { libelle: "N° de série" },
                { libelle: "Modèle" },
                { libelle: "Statut" },
                { libelle: "Client", masquerMobile: true },
                { libelle: "BL", masquerMobile: true },
              ]}
            >
              {machines.map((m) => (
                <tr key={m.id}>
                  <td className={`${CELLULE} font-mono text-[0.85rem] whitespace-nowrap`}>
                    {m.numero_serie}
                  </td>
                  <td className={CELLULE}>
                    <span className="font-mono text-[0.8rem] text-brand">{m.produit_reference}</span>
                    <span className="block">{m.produit_nom}</span>
                  </td>
                  <td className={CELLULE}>
                    {m.statut === "en_stock" ? (
                      <span className="rounded-full bg-jade/10 px-2.5 py-1 text-[0.75rem] font-medium text-jade">
                        En stock
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber/10 px-2.5 py-1 text-[0.75rem] font-medium text-amber">
                        Livrée{m.livree_le && ` le ${formaterDate(m.livree_le)}`}
                      </span>
                    )}
                  </td>
                  <td className={`${CELLULE} hidden sm:table-cell`}>
                    {m.client_id ? (
                      <Link href={`/clients/${m.client_id}`} className="hover:text-brand">
                        {m.client_nom ?? "—"}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={`${CELLULE} hidden font-mono text-[0.8rem] sm:table-cell`}>
                    {m.bl_id ? (
                      <Link href={`/livraisons/${m.bl_id}`} className="text-brand hover:text-navy-deep">
                        {m.bl_numero}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </Tableau>
          )}
        </div>
      </Reveler>
    </>
  );
}
