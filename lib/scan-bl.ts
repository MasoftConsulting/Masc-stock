/**
 * Règles du scan de BL signé, partagées entre le formulaire (client) et
 * l'action serveur.
 */

export const BUCKET_SCANS_BL = "bl-scans";

/** 8 Mo : aligné sur `file_size_limit` du bucket et `serverActions.bodySizeLimit`. */
export const TAILLE_MAX_SCAN = 8 * 1024 * 1024;

export const TYPES_SCAN: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const ACCEPT_SCAN = Object.keys(TYPES_SCAN).join(",");
