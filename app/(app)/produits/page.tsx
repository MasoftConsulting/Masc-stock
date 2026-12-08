import { Reveler } from "@/components/reveler";
import { Bandeau, EnTetePage } from "@/components/ui";
import { listerCategories } from "@/lib/categories";
import { listerEquipements } from "@/lib/equipements";
import { extrairePatternsCompatibles } from "@/lib/compatibilite";
import {
  listerProduitsAvecClients,
  listerDetailsClientsProduits,
} from "@/lib/produits-detail";
import { OngletsStock } from "@/components/onglets-stock";
import { filtrerParVue, lireVueStock } from "@/lib/stock-interne";
import { GestionProduits } from "./gestion-produits";

export const dynamic = "force-dynamic";

export default async function PageProduits({ searchParams }: PageProps<"/produits">) {
  const sp = await searchParams;
  const erreur = typeof sp.erreur === "string" ? sp.erreur : undefined;
  const vue = lireVueStock(sp.stock);

  const [produits, categories, equipements, detailsParProduit] = await Promise.all([
    listerProduitsAvecClients(),
    listerCategories(),
    listerEquipements(),
    listerDetailsClientsProduits(),
  ]);

  const suggestionsCompatibilite = extrairePatternsCompatibles(equipements);

  return (
    <>
      <Reveler>
        <EnTetePage rubrique="Référentiel" titre="Produits">
          {vue === "interne"
            ? "Fournitures propres à MA SOFT (gourdes, badges…) : elles ne sont jamais livrées aux clients."
            : "Toutes les références consommables que vous stockez, avec le stock disponible chez vous et chez vos clients."}
        </EnTetePage>
        <OngletsStock chemin="/produits" vue={vue} />
      </Reveler>

      {sp.supprime && <Bandeau ton="succes">Produit supprimé.</Bandeau>}
      {erreur && <Bandeau ton="erreur">{erreur}</Bandeau>}

      <Reveler delai={90}>
        <div className="mt-10">
          <GestionProduits
            key={vue}
            interne={vue === "interne"}
            produits={filtrerParVue(produits, vue)}
            categories={categories}
            suggestionsCompatibilite={suggestionsCompatibilite}
            detailsParProduit={detailsParProduit}
          />
        </div>
      </Reveler>
    </>
  );
}