import { notFound } from "next/navigation";
import Link from "next/link";
import { Reveler } from "@/components/reveler";
import { Carte, EnTetePage } from "@/components/ui";
import { lireBonLivraison } from "@/lib/bons-livraison";
import { formaterDate } from "@/lib/format";
import { FormulaireScanBL } from "../formulaire-scan";

export const dynamic = "force-dynamic";

/**
 * Fiche d'un BL côté scan :
 * - sans scan : lien d'impression + envoi du scan signé ;
 * - avec scan : le scan seul fait foi (plus d'impression ni de modification).
 */
export default async function PageBL({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bl = await lireBonLivraison(id);
  if (!bl) notFound();

  const urlScan = `/livraisons/${bl.id}/scan`;
  const estPdf = bl.scan_type === "application/pdf";

  return (
    <>
      <Reveler>
        <EnTetePage
          rubrique="Bon de livraison"
          titre={
            <>
              {bl.numero}
              <br />
              <span className="text-ink-faint">{bl.client_nom}</span>
            </>
          }
          avant={
            <Link href="/livraisons" className="text-[0.85rem] text-ink-soft hover:text-ink">
              ← Bons de livraison
            </Link>
          }
        >
          Livré le {formaterDate(bl.date_livraison)} · émis par {bl.emis_par}
          {bl.numero_papier && <> · BL papier n° {bl.numero_papier}</>}
          {bl.archive_le && <> · <span className="text-rouille">archivé le {formaterDate(bl.archive_le)}</span></>}
        </EnTetePage>
      </Reveler>

      {bl.scan_chemin ? (
        <>
          <Reveler delai={60}>
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-jade/10 px-5 py-3.5 text-[0.85rem] text-jade">
              <span>
                Scan signé joint le {formaterDate(bl.scan_joint_le ?? bl.updated_at)}. Ce BL n’est plus
                réimprimable ni modifiable.
              </span>
              <span className="flex gap-2">
                <a
                  href={urlScan}
                  target="_blank"
                  rel="noopener"
                  className="rounded-full bg-white/70 px-4 py-1.5 font-medium text-ink hover:bg-white"
                >
                  Ouvrir
                </a>
                <a
                  href={`${urlScan}?telecharger=1`}
                  className="rounded-full bg-white/70 px-4 py-1.5 font-medium text-ink hover:bg-white"
                >
                  Télécharger
                </a>
              </span>
            </div>
          </Reveler>

          <Reveler delai={90}>
            <Carte className="mt-6" interieur="p-2 sm:p-3">
              {estPdf ? (
                <iframe
                  src={urlScan}
                  title={`Scan du BL ${bl.numero}`}
                  className="h-[80vh] w-full rounded-[1.2rem] bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={urlScan}
                  alt={`Scan du BL ${bl.numero}`}
                  className="mx-auto max-h-[80vh] w-auto rounded-[1.2rem] object-contain"
                />
              )}
            </Carte>
          </Reveler>

          <Reveler delai={120}>
            <Carte className="mt-6">
              <p className="text-[0.9rem] font-medium text-ink">Mauvais fichier ?</p>
              <p className="mt-1 mb-4 text-[0.82rem] text-ink-soft">
                Vous pouvez remplacer le scan. Le BL reste verrouillé.
              </p>
              <FormulaireScanBL id={bl.id} numero={bl.numero} remplacement />
            </Carte>
          </Reveler>
        </>
      ) : (
        <Reveler delai={60}>
          <Carte className="mt-8">
            <p className="font-display text-[1.1rem] font-semibold text-ink">En attente du scan signé</p>
            <p className="mt-1 mb-5 text-[0.85rem] text-ink-soft">
              Une fois le BL imprimé et signé par le client, scannez-le et joignez-le ici (PDF, JPG,
              PNG ou WEBP, 8 Mo max). Après cela, le BL ne pourra plus être réimprimé.
            </p>
            <FormulaireScanBL id={bl.id} numero={bl.numero} />
            <div className="mt-5 border-t border-ink/10 pt-4">
              <Link
                href={`/impression/bl/${bl.id}`}
                className="text-[0.85rem] font-medium text-brand hover:text-navy-deep"
              >
                Imprimer le BL →
              </Link>
            </div>
          </Carte>
        </Reveler>
      )}
    </>
  );
}
