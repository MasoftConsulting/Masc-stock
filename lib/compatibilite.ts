import type { Equipement } from "./types-stock";

/**
 * Normalise une chaîne pour comparaison :
 * minuscules, sans tirets, espaces, points, underscores.
 * "SHARP-BP50M26" → "sharpbp50m26"
 */
function normaliser(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Convertit un pattern de compatibilité en RegExp.
 * "BP-50Mxx" → /bp50m\w{2}/i
 * "xx" (ou "XX") agit comme wildcard de 2 caractères alphanumériques.
 */
function patternVersRegex(pattern: string): RegExp {
  const normalise = normaliser(pattern);
  const avecWildcards = normalise.replace(/xx/g, "\\w{2}");
  return new RegExp(avecWildcards, "i");
}

/**
 * Découpe la chaîne de compatibilité en patterns individuels.
 * Accepte : virgule, point-virgule, pipe, slash, retour à la ligne.
 */
function extrairePatterns(compatibilite: string): string[] {
  return compatibilite
    .split(/[,;\n\r|/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Vérifie si UN équipement correspond à la compatibilité d'un produit.
 * - Ignore le préfixe fabricant (SHARP-, CANON-, etc.)
 * - Gère les wildcards "xx"
 * - Insensible à la casse et aux tirets
 */
export function equipementCompatible(
  equipement: Pick<Equipement, "marque_modele">,
  compatibilite: string | null,
): boolean {
  if (!compatibilite || !equipement.marque_modele) return false;

  const modeleNormalise = normaliser(equipement.marque_modele);
  const patterns = extrairePatterns(compatibilite);

  return patterns.some((pattern) => {
    try {
      return patternVersRegex(pattern).test(modeleNormalise);
    } catch {
      return false;
    }
  });
}

/**
 * Vérifie si un produit (via sa compatibilité) est compatible avec
 * AU MOINS UN équipement de la liste fournie.
 */
export function produitCompatibleAvecEquipements(
  compatibilite: string | null,
  equipements: Equipement[],
): boolean {
  if (!compatibilite) return false;
  return equipements.some((e) => equipementCompatible(e, compatibilite));
}

/* ------------------------------------------------- suggestions de compatibilité */

/**
 * Préfixes fabricant à retirer des `marque_modele` avant déduction du pattern.
 * Tous en majuscules, avec le tiret final.
 */
const PREFIXES_FABRICANT = [
  "SHARP-", "CANON-", "HP-", "HEWLETT-PACKARD-", "EPSON-", "KYOCERA-",
  "RICOH-", "KONICA-", "MINOLTA-", "KONICA MINOLTA-", "BROTHER-",
  "XEROX-", "SAMSUNG-", "LEXMARK-", "OKI-", "TOSHIBA-", "PANASONIC-",
  "DELL-", "LENOVO-", "UTAX-", "TRIUMPH-ADLER-", "OLIVETTI-",
];

/**
 * Transforme un modèle brut en pattern de suggestion :
 *  - "SHARP-BP50M26" → "BP50Mxx"
 *  - "SHARP-BP71C31" → "BP71Cxx"
 *  - "SHARP-BP-C533WD" → "BP-C533WD" (pas de chiffres finaux)
 *  - "MXB468PEU" → "MXB468PEU"
 */
function modeleVersPattern(marqueModele: string): string | null {
  let modele = marqueModele.trim().toUpperCase();
  if (!modele) return null;

  // 1. Retirer le préfixe fabricant s'il est connu
  for (const prefixe of PREFIXES_FABRICANT) {
    if (modele.startsWith(prefixe)) {
      modele = modele.slice(prefixe.length);
      break;
    }
  }

  // 2. Remplacer les 2 derniers chiffres par "xx" s'ils terminent le modèle
  //    (garde-fou : le préfixe doit contenir au moins une lettre)
  const match = modele.match(/^(.+?[A-Z])(\d{2,3})$/);
  if (match) {
    return `${match[1]}xx`;
  }

  return modele;
}

/**
 * Déduit la liste des patterns de modèles compatibles à suggérer,
 * à partir des `marque_modele` distincts des équipements existants.
 *
 * Résultat : liste unique et triée, prête pour des chips cliquables.
 * Exemple : ["BP50Mxx", "BP71Cxx", "MXB427PWEU", "MXB468PEU"]
 */
export function extrairePatternsCompatibles(
  equipements: Equipement[],
): string[] {
  const vus = new Set<string>();

  for (const equipement of equipements) {
    const modele = equipement.marque_modele?.trim();
    if (!modele) continue;

    const pattern = modeleVersPattern(modele);
    if (pattern && pattern.length >= 3) {
      vus.add(pattern);
    }
  }

  return Array.from(vus).sort((a, b) => a.localeCompare(b));
}