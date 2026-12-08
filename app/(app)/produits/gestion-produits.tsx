"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import {
  basculerActifProduitAction,
  creerProduitAction,
  modifierProduitAction,
  supprimerProduitAction,
  type EtatProduit,
} from "./actions";
import {
  statutStock,
  type Categorie,
  type DetailProduitClient,
  type ProduitAvecClients,
  type StatutStock,
} from "@/lib/types-stock";
import { correspond, estCategorieMachine, normaliser } from "@/lib/format";
import { CELLULE, Carte, Grille, MessageErreur, Tableau, Tuile, Vide } from "@/components/ui";
import { BasculeVue, useVue } from "@/components/vue";
import { useSuccesAction } from "@/components/toasts";
import { DetailClients } from "./detail-clients";

type FiltreStatut = "" | "en_stock" | "bas" | "rupture";

const BOUTON_DISCRET =
  "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[0.85rem] text-ink-soft transition-all duration-500 ease-mass hover:bg-ink/5 hover:text-ink";

const COULEUR_STATUT: Record<StatutStock, string> = {
  rupture: "text-rouille",
  bas: "text-amber",
  ok: "text-ink",
};

const BADGES: Record<StatutStock, { libelle: string; classe: string }> = {
  rupture: { libelle: "Rupture", classe: "bg-rouille/10 text-rouille" },
  bas: { libelle: "À commander", classe: "bg-amber/10 text-amber" },
  ok: { libelle: "OK", classe: "bg-jade/10 text-jade" },
};

export function GestionProduits({
  produits,
  categories,
  suggestionsCompatibilite,
  detailsParProduit,
}: {
  produits: ProduitAvecClients[];
  categories: Categorie[];
  suggestionsCompatibilite: string[];
  detailsParProduit: Record<string, DetailProduitClient[]>;
}) {
  const [vue, setVue] = useVue("produits");
  const [creation, setCreation] = useState(produits.length === 0);
  const [recherche, setRecherche] = useState("");
  const [categorieFiltre, setCategorieFiltre] = useState("");
  const [statutFiltre, setStatutFiltre] = useState<FiltreStatut>("");

  const filtres = useMemo(() => {
    const terme = normaliser(recherche);
    return produits.filter((p) => {
      if (!correspond(terme, p.reference, p.nom, p.description, p.compatibilite, p.categorie_nom)) {
        return false;
      }
      if (categorieFiltre && p.categorie_id !== categorieFiltre) return false;
      const statut = statutStock(p.quantite, p.seuil_alerte);
      if (statutFiltre === "en_stock" && statut === "rupture") return false;
      if (statutFiltre === "bas" && statut === "ok") return false;
      if (statutFiltre === "rupture" && statut !== "rupture") return false;
      return true;
    });
  }, [produits, recherche, categorieFiltre, statutFiltre]);

  const aDesFiltres = Boolean(recherche || categorieFiltre || statutFiltre);
  const effacer = () => {
    setRecherche("");
    setCategorieFiltre("");
    setStatutFiltre("");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {creation ? (
          <span />
        ) : (
          <button
            type="button"
            onClick={() => setCreation(true)}
            className="rounded-full bg-ink px-5 py-3 text-[0.9rem] font-medium text-white shadow-flottant transition-all duration-500 ease-mass hover:bg-navy-deep active:scale-[0.98]"
          >
            + Ajouter un produit
          </button>
        )}
        {produits.length > 0 && <BasculeVue vue={vue} onChange={setVue} />}
      </div>

      {creation && (
        <BlocCreation
          categories={categories}
          suggestionsCompatibilite={suggestionsCompatibilite}
          onFermer={() => setCreation(false)}
        />
      )}

      {produits.length > 0 && (
        <Carte interieur="grid gap-3 p-4 sm:grid-cols-[2fr_1fr_1fr]">
          <label className="block">
            <span className="etiquette">Rechercher</span>
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              className="champ"
              placeholder="Référence, nom, imprimante…"
              autoComplete="off"
            />
          </label>
          <label className="block">
            <span className="etiquette">Catégorie</span>
            <select value={categorieFiltre} onChange={(e) => setCategorieFiltre(e.target.value)} className="champ">
              <option value="">Toutes</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.nom}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="etiquette">Stock</span>
            <select
              value={statutFiltre}
              onChange={(e) => setStatutFiltre(e.target.value as FiltreStatut)}
              className="champ"
            >
              <option value="">Tous</option>
              <option value="en_stock">En stock</option>
              <option value="bas">À réapprovisionner</option>
              <option value="rupture">En rupture</option>
            </select>
          </label>
          {aDesFiltres && (
            <div className="flex items-center justify-between gap-2 sm:col-span-3">
              <span className="text-[0.85rem] text-ink-soft">{filtres.length} sur {produits.length}</span>
              <button type="button" onClick={effacer} className="text-[0.85rem] text-ink-soft underline underline-offset-4 hover:text-ink">
                Effacer les filtres
              </button>
            </div>
          )}
        </Carte>
      )}

      {produits.length === 0 ? (
        <Carte><Vide>Aucun produit. Créez votre première référence ci-dessus.</Vide></Carte>
      ) : filtres.length === 0 ? (
        <Carte>
          <Vide>
            Aucun produit ne correspond.{" "}
            <button type="button" onClick={effacer} className="underline underline-offset-4 hover:text-ink">
              Effacer les filtres
            </button>
          </Vide>
        </Carte>
      ) : vue === "liste" ? (
        <Tableau
          colonnes={[
            { libelle: "Référence" },
            { libelle: "Produit" },
            { libelle: "Compatible", masquerMobile: true },
            { libelle: "Stock MA SOFT", droite: true },
            { libelle: "Chez les clients", droite: true },
            { libelle: "Statut", masquerMobile: true },
            { libelle: "", droite: true },
          ]}
        >
          {filtres.map((p) => (
            <LigneProduit
              key={p.id}
              produit={p}
              categories={categories}
              suggestionsCompatibilite={suggestionsCompatibilite}
              details={detailsParProduit[p.id] ?? []}
            />
          ))}
        </Tableau>
      ) : (
        <Grille>
          {filtres.map((p) => (
            <TuileProduit
              key={p.id}
              produit={p}
              categories={categories}
              suggestionsCompatibilite={suggestionsCompatibilite}
              details={detailsParProduit[p.id] ?? []}
            />
          ))}
        </Grille>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ vue liste */

function LigneProduit({
  produit: p,
  categories,
  suggestionsCompatibilite,
  details,
}: {
  produit: ProduitAvecClients;
  categories: Categorie[];
  suggestionsCompatibilite: string[];
  details: DetailProduitClient[];
}) {
  const [edition, setEdition] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const statut = statutStock(p.quantite, p.seuil_alerte);

  return (
    <>
      <tr
        className={`cursor-pointer transition-colors ${p.actif ? "hover:bg-ink/2" : "bg-ink/2 text-ink-faint"}`}
        onClick={() => !edition && setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <td className={`${CELLULE} font-mono text-[0.85rem] whitespace-nowrap text-brand`}>
          {p.reference}
        </td>
        <td className={CELLULE}>
          <div className="flex items-start gap-2">
            <span className="mt-0.5 shrink-0 text-[0.7rem] text-ink-faint" aria-hidden="true">
              {expanded ? "▾" : "▸"}
            </span>
            <div className="min-w-0">
              <span className="font-medium">{p.nom}</span>
              {p.suivi_serie && (
                <span className="ml-2 rounded-full bg-brand/10 px-2 py-0.5 text-[0.7rem] font-medium text-brand">
                  N° de série
                </span>
              )}
              {!p.actif && <span className="ml-2 text-[0.8rem]">(désactivé)</span>}
              <span className="block text-[0.8rem] text-ink-faint">{p.categorie_nom ?? "Non classé"}</span>
            </div>
          </div>
        </td>
        <td className={`${CELLULE} hidden text-[0.85rem] text-ink-soft sm:table-cell`}>
          {p.compatibilite ?? "—"}
        </td>
        <td className={`${CELLULE} text-right whitespace-nowrap`}>
          <span className={`font-display text-[1.15rem] font-semibold ${COULEUR_STATUT[statut]}`}>
            {p.quantite}
          </span>
          <span className="ml-1 text-[0.8rem] text-ink-faint">/ {p.seuil_alerte}</span>
        </td>
        <td className={`${CELLULE} text-right whitespace-nowrap`}>
          {p.nb_clients === 0 ? (
            <span className="text-[0.8rem] text-ink-faint">—</span>
          ) : (
            <>
              <span className="font-display text-[1.05rem] font-semibold text-ink">
                {p.total_chez_clients}
              </span>
              <span className="block text-[0.75rem] text-ink-faint">
                {p.nb_clients} client{p.nb_clients > 1 ? "s" : ""}
              </span>
            </>
          )}
        </td>
        <td className={`${CELLULE} hidden sm:table-cell`}>
          <BadgeStatut statut={statut} />
        </td>
        <td className={`${CELLULE} text-right whitespace-nowrap`} onClick={(e) => e.stopPropagation()}>
          <ActionsRapides produit={p} onModifier={() => setEdition((v) => !v)} edition={edition} />
        </td>
      </tr>

      {expanded && !edition && (
        <tr>
          <td colSpan={7} className="bg-ink/2 px-4 py-4 sm:px-6">
            <DetailClients produit={p} details={details} />
          </td>
        </tr>
      )}

      {edition && (
        <tr>
          <td colSpan={7} className="bg-ink/2 px-4 py-5 sm:px-6">
            <PanneauEdition
              produit={p}
              categories={categories}
              suggestionsCompatibilite={suggestionsCompatibilite}
              onFermer={() => setEdition(false)}
            />
          </td>
        </tr>
      )}
    </>
  );
}

/* ------------------------------------------------------------ vue grille */

function TuileProduit({
  produit: p,
  categories,
  suggestionsCompatibilite,
  details,
}: {
  produit: ProduitAvecClients;
  categories: Categorie[];
  suggestionsCompatibilite: string[];
  details: DetailProduitClient[];
}) {
  const [edition, setEdition] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const statut = statutStock(p.quantite, p.seuil_alerte);

  if (edition) {
    return (
      <Tuile large>
        <PanneauEdition
          produit={p}
          categories={categories}
          suggestionsCompatibilite={suggestionsCompatibilite}
          onFermer={() => setEdition(false)}
        />
      </Tuile>
    );
  }

  return (
    <Tuile attenue={!p.actif} large={expanded}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[0.85rem] text-brand">{p.reference}</p>
          <h3 className="mt-0.5 truncate font-display text-[1.05rem] font-semibold tracking-[-0.02em]">{p.nom}</h3>
          <p className="truncate text-[0.8rem] text-ink-faint">
            {p.categorie_nom ?? "Non classé"}
            {p.compatibilite && ` · ${p.compatibilite}`}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-display text-[1.6rem] leading-none font-semibold ${COULEUR_STATUT[statut]}`}>
            {p.quantite}
          </p>
          <p className="mt-1 text-[0.75rem] text-ink-faint">seuil {p.seuil_alerte}</p>
        </div>
      </div>

      {p.nb_clients > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-3 flex w-full items-center justify-between rounded-full bg-brand/5 px-3 py-1.5 text-[0.78rem] text-brand transition-colors hover:bg-brand/10"
        >
          <span>
            {p.nb_clients} client{p.nb_clients > 1 ? "s" : ""} · {p.total_chez_clients} unité{p.total_chez_clients > 1 ? "s" : ""} en stock
          </span>
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
        </button>
      )}

      {expanded && (
        <div className="mt-3">
          <DetailClients produit={p} details={details} />
        </div>
      )}

      <div className="mt-auto pt-3">
        <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2.5">
          {p.actif ? <BadgeStatut statut={statut} /> : <span className="text-[0.8rem] text-ink-faint">Désactivé</span>}
          <ActionsRapides produit={p} onModifier={() => setEdition(true)} edition={false} />
        </div>
      </div>
    </Tuile>
  );
}

/* ------------------------------------------------------- actions partagées */

function ActionsRapides({
  produit: p,
  onModifier,
  edition,
}: {
  produit: ProduitAvecClients;
  onModifier: () => void;
  edition: boolean;
}) {
  return (
    <span className="inline-flex items-center">
      {p.actif && (
        <>
          <Link
            href={`/mouvements?nouveau=entree&produit=${p.id}`}
            className={BOUTON_DISCRET}
            title="Enregistrer une entrée"
          >
            <span aria-hidden="true" className="text-jade">↑</span>
            <span className="hidden lg:inline">Entrée</span>
          </Link>
          {p.quantite > 0 && !p.suivi_serie && (
            <Link
              href={`/mouvements?nouveau=sortie&produit=${p.id}`}
              className={BOUTON_DISCRET}
              title="Enregistrer une sortie"
            >
              <span aria-hidden="true" className="text-amber">↓</span>
              <span className="hidden lg:inline">Sortie</span>
            </Link>
          )}
        </>
      )}
      <button type="button" onClick={onModifier} aria-expanded={edition} className={BOUTON_DISCRET}>
        {edition ? "Fermer" : "Modifier"}
      </button>
    </span>
  );
}

function BadgeStatut({ statut }: { statut: StatutStock }) {
  const { libelle, classe } = BADGES[statut];
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-[0.78rem] font-medium whitespace-nowrap ${classe}`}>
      {libelle}
    </span>
  );
}

/* --------------------------------------------------------- champ compatibilité */

function ChampCompatibilite({
  defaultValue,
  suggestions,
}: {
  defaultValue?: string;
  suggestions: string[];
}) {
  const [valeur, setValeur] = useState(defaultValue ?? "");

  const ajouter = (pattern: string) => {
    const actuels = valeur.split(",").map((s) => s.trim()).filter(Boolean);
    if (actuels.some((v) => v.toLowerCase() === pattern.toLowerCase())) return;
    setValeur([...actuels, pattern].join(", "));
  };

  const actuelsSet = new Set(
    valeur.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  );
  const disponibles = suggestions.filter((s) => !actuelsSet.has(s.toLowerCase()));

  return (
    <label className="block">
      <span className="etiquette">Imprimantes compatibles</span>
      <input
        name="compatibilite"
        value={valeur}
        onChange={(e) => setValeur(e.target.value)}
        className="champ"
        placeholder="Ex. BP-70C31, BP-70C36"
        autoComplete="off"
      />
      {disponibles.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[0.72rem] text-ink-faint">Suggestions :</span>
          {disponibles.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => ajouter(s)}
              className="rounded-full bg-ink/5 px-2.5 py-1 font-mono text-[0.72rem] text-ink-soft transition-colors hover:bg-brand/10 hover:text-brand"
              title={`Ajouter « ${s} »`}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </label>
  );
}

/* --------------------------------------------------------- champs communs */

function ChampsProduit({
  categories,
  produit,
  suggestionsCompatibilite,
}: {
  categories: Categorie[];
  produit?: ProduitAvecClients;
  suggestionsCompatibilite: string[];
}) {
  // La case « n° de série » n'existe que pour la catégorie Imprimantes.
  const [categorieId, setCategorieId] = useState(produit?.categorie_id ?? "");
  const categorie = categories.find((c) => c.id === categorieId);
  const machinePossible = estCategorieMachine(categorie?.nom);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="etiquette">Référence *</span>
          <input
            name="reference"
            defaultValue={produit?.reference}
            className="champ font-mono"
            placeholder="Ex. BP-GT70CA"
            required
            autoComplete="off"
          />
        </label>
        <label className="block">
          <span className="etiquette">Nom *</span>
          <input
            name="nom"
            defaultValue={produit?.nom}
            className="champ"
            placeholder="Ex. Toner cyan"
            required
            autoComplete="off"
          />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_8rem]">
        <label className="block">
          <span className="etiquette">Catégorie</span>
          <select
            name="categorie_id"
            value={categorieId}
            onChange={(e) => setCategorieId(e.target.value)}
            className="champ"
          >
            <option value="">— Non classé —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.nom}</option>
            ))}
          </select>
        </label>
        <ChampCompatibilite
          defaultValue={produit?.compatibilite ?? ""}
          suggestions={suggestionsCompatibilite}
        />
        <label className="block">
          <span className="etiquette">Seuil d&apos;alerte</span>
          <input
            name="seuil_alerte"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            defaultValue={produit?.seuil_alerte ?? 1}
            className="champ font-mono"
          />
        </label>
      </div>

      <label className="block">
        <span className="etiquette">Description</span>
        <input
          name="description"
          defaultValue={produit?.description ?? ""}
          className="champ"
          placeholder="Optionnel"
          autoComplete="off"
        />
      </label>

      {machinePossible && (
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-ink/[0.03] px-4 py-3">
        <input
          type="checkbox"
          name="suivi_serie"
          defaultChecked={produit?.suivi_serie ?? false}
          className="case mt-0.5"
        />
        <span className="text-[0.85rem]">
          <span className="font-medium text-ink">Machine suivie par numéro de série</span>
          <span className="block text-ink-faint">
            Imprimantes, copieurs… Chaque unité est saisie avec son n° de série à l&apos;entrée,
            sort uniquement par un BL et rejoint les équipements du client. Modifiable seulement
            quand le stock est à 0.
          </span>
        </span>
      </label>
      )}
    </>
  );
}

/* --------------------------------------------------------- création */

function BlocCreation({
  categories,
  suggestionsCompatibilite,
  onFermer,
}: {
  categories: Categorie[];
  suggestionsCompatibilite: string[];
  onFermer: () => void;
}) {
  const [etat, action, enCours] = useActionState<EtatProduit, FormData>(creerProduitAction, {});
  useSuccesAction(etat);

  return (
    <Carte>
      <header className="mb-6 flex items-start justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <h2 className="font-display text-[1.2rem] font-semibold tracking-[-0.03em]">Ajouter un produit</h2>
          <p className="mt-1 text-[0.85rem] text-ink-faint">
            La référence doit être unique. Le stock démarre à 0 : faites ensuite une entrée.
          </p>
        </div>
        <button type="button" onClick={onFermer} className={BOUTON_DISCRET}>
          Fermer
        </button>
      </header>

      <form key={etat.token ?? "vierge"} action={action} className="space-y-4">
        <ChampsProduit categories={categories} suggestionsCompatibilite={suggestionsCompatibilite} />
        {etat.erreur && <MessageErreur>{etat.erreur}</MessageErreur>}
        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={enCours}
            className="rounded-full bg-ink px-6 py-3 text-[0.9rem] font-medium text-white transition-all duration-500 ease-mass hover:bg-navy-deep active:scale-[0.98] disabled:opacity-60"
          >
            {enCours ? "Création…" : "Créer le produit"}
          </button>
        </div>
      </form>
    </Carte>
  );
}

/* ---------------------------------------------- édition (liste et grille) */

function PanneauEdition({
  produit,
  categories,
  suggestionsCompatibilite,
  onFermer,
}: {
  produit: ProduitAvecClients;
  categories: Categorie[];
  suggestionsCompatibilite: string[];
  onFermer: () => void;
}) {
  const [etat, action, enCours] = useActionState<EtatProduit, FormData>(modifierProduitAction, {});
  useSuccesAction(etat, onFermer);
  const [confirmeSuppression, setConfirmeSuppression] = useState(false);

  return (
    <div className="space-y-4">
      <p className="text-[0.85rem] font-medium text-ink-soft">
        Modifier <span className="font-mono text-brand">{produit.reference}</span>
      </p>
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={produit.id} />
        <ChampsProduit
          categories={categories}
          produit={produit}
          suggestionsCompatibilite={suggestionsCompatibilite}
        />
        {etat.erreur && <MessageErreur>{etat.erreur}</MessageErreur>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onFermer} className={BOUTON_DISCRET}>
            Annuler
          </button>
          <button
            type="submit"
            disabled={enCours}
            className="rounded-full bg-ink px-5 py-2.5 text-[0.9rem] font-medium text-white transition-all duration-500 ease-mass hover:bg-navy-deep active:scale-[0.97] disabled:opacity-60"
          >
            {enCours ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
        <form action={basculerActifProduitAction}>
          <input type="hidden" name="id" value={produit.id} />
          <input type="hidden" name="actif" value={produit.actif ? "0" : "1"} />
          <button type="submit" className={BOUTON_DISCRET}>
            {produit.actif ? "Désactiver le produit" : "Réactiver le produit"}
          </button>
        </form>
        {confirmeSuppression ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-[0.85rem] text-ink-soft">Supprimer définitivement ?</span>
            <form action={supprimerProduitAction}>
              <input type="hidden" name="id" value={produit.id} />
              <button
                type="submit"
                className="rounded-full bg-rouille px-3.5 py-1.5 text-[0.85rem] font-medium text-white active:scale-[0.97]"
              >
                Oui, supprimer
              </button>
            </form>
            <button type="button" onClick={() => setConfirmeSuppression(false)} className={BOUTON_DISCRET}>
              Non
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmeSuppression(true)}
            className="rounded-full px-3 py-1.5 text-[0.85rem] text-ink-faint transition-all duration-500 ease-mass hover:bg-rouille/10 hover:text-rouille"
          >
            Supprimer
          </button>
        )}
      </div>
    </div>
  );
}