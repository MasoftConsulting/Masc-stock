import type { NextRequest } from "next/server";
import { lireSession } from "@/lib/session";
import { lireScanBL } from "@/lib/bons-livraison";

/**
 * Sert le scan du BL signé depuis le bucket privé.
 * `?telecharger=1` force le téléchargement, sinon affichage dans le navigateur.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/livraisons/[id]/scan">) {
  // Les route handlers ne passent pas par les Server Actions : on revérifie la session.
  if (!(await lireSession())) {
    return new Response("Non autorisé.", { status: 401 });
  }

  const { id } = await ctx.params;
  const scan = await lireScanBL(id);
  if (!scan) return new Response("Aucun scan pour ce BL.", { status: 404 });

  const nom = scan.nom.replace(/[^A-Za-z0-9._-]/g, "_");
  const disposition = request.nextUrl.searchParams.has("telecharger") ? "attachment" : "inline";

  return new Response(scan.fichier, {
    headers: {
      "Content-Type": scan.type,
      "Content-Disposition": `${disposition}; filename="${nom}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
