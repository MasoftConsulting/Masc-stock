import { Reveler } from "@/components/reveler";
import { Bandeau, EnTetePage } from "@/components/ui";
import { listerCategories } from "@/lib/categories";
import { listerEquipements } from "@/lib/equipements";
import { extrairePatternsCompatibles } from "@/lib/compatibilite";
import {
  listerProduitsAvecClients,
  listerDetailsClientsProduits,
} from "@/lib/produits-detail";
import { GestionProduits } from "./gestion-produits";

export const dynamic = "force-dynamic";

export default async function PageProduits({ searchParams }: PageProps<"/produits">) {
  const sp = await searchParams;
  const erreur = typeof sp.erreur === "string" ? sp.erreur : undefined;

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
          Toutes les références consommables que vous stockez, avec le stock
          disponible chez vous et chez vos clients.
        </EnTetePage>
      </Reveler>

      {sp.supprime && <Bandeau ton="succes">Produit supprimé.</Bandeau>}
      {erreur && <Bandeau ton="erreur">{erreur}</Bandeau>}

      <Reveler delai={90}>
        <div className="mt-10">
          <GestionProduits
            produits={produits}
            categories={categories}
            suggestionsCompatibilite={suggestionsCompatibilite}
            detailsParProduit={detailsParProduit}
          />
        </div>
      </Reveler>
    </>
  );
}