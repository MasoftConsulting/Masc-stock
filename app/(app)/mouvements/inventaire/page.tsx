import Link from "next/link";
import { Reveler } from "@/components/reveler";
import { EnTetePage } from "@/components/ui";
import { listerProduitsComplet } from "@/lib/produits";
import { OngletsStock } from "@/components/onglets-stock";
import { filtrerParVue, lireVueStock } from "@/lib/stock-interne";
import { GestionInventaire } from "./gestion-inventaire";

export const dynamic = "force-dynamic";

export default async function PageInventaire({ searchParams }: PageProps<"/mouvements/inventaire">) {
  const vue = lireVueStock((await searchParams).stock);
  const produits = await listerProduitsComplet();
  const actifs = filtrerParVue(produits, vue).filter((p) => p.actif);

  return (
    <>
      <Reveler>
        <EnTetePage
          rubrique="Inventaire physique"
          titre="Inventaire"
          avant={
            <Link
              href={vue === "interne" ? "/mouvements?stock=interne" : "/mouvements"}
              className="inline-flex items-center gap-2 text-[0.9rem] text-ink-soft transition-colors duration-500 ease-mass hover:text-ink"
            >
              <span aria-hidden="true">←</span> Mouvements
            </Link>
          }
        >
          Saisissez les quantités réellement comptées. Un ajustement sera créé
          pour chaque écart avec le stock au moment de la validation.
        </EnTetePage>
        <OngletsStock chemin="/mouvements/inventaire" vue={vue} />
      </Reveler>

      <Reveler delai={90}>
        <div className="mt-10">
          <GestionInventaire key={vue} produits={actifs} />
        </div>
      </Reveler>
    </>
  );
}
