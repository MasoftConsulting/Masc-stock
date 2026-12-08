import { notFound } from "next/navigation";
import Link from "next/link";
import { Reveler } from "@/components/reveler";
import { lireBonLivraison } from "@/lib/bons-livraison";
import { listerClients } from "@/lib/clients";
import { listerProduitsComplet } from "@/lib/produits";
import { listerContacts } from "@/lib/contacts";
import { listerEquipements } from "@/lib/equipements";
import { listerMachinesPourBL } from "@/lib/machines";
import { formaterDate } from "@/lib/format";
import { FormulaireBL } from "../../nouveau/formulaire-bl";

export const dynamic = "force-dynamic";

export default async function PageModifierBL({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [bl, clients, produits, contacts, equipements, machines] = await Promise.all([
    lireBonLivraison(id),
    listerClients(),
    listerProduitsComplet(),
    listerContacts(),
    listerEquipements(),
    listerMachinesPourBL(id),
  ]);

  if (!bl) notFound();

  // ⚠️ Garde-fou : on refuse l'édition d'un BL archivé
  if (bl.archive_le) {
    return (
      <Reveler>
        <header className="pt-8 md:pt-14">
          <h1 className="font-display text-[2.4rem] font-semibold tracking-[-0.045em]">
            BL archivé<br />
            <span className="text-ink-faint">{bl.numero}</span>
          </h1>
        </header>
        <div className="mt-8 rounded-2xl bg-amber/10 px-5 py-4 text-[0.9rem] text-amber">
          <p className="font-medium">Ce bon de livraison est archivé.</p>
          <p className="mt-1 text-[0.85rem]">
            Archivé le {formaterDate(bl.archive_le)}
            {bl.archive_motif && ` · Motif : « ${bl.archive_motif} »`}
          </p>
          <p className="mt-3 text-[0.85rem]">
            Pour le modifier, restaurez-le d'abord depuis la liste des livraisons.
          </p>
          <div className="mt-4 flex gap-2">
            <Link
              href="/livraisons?vue=archives"
              className="rounded-full bg-ink px-5 py-2.5 text-[0.85rem] font-medium text-white hover:bg-navy-deep"
            >
              Voir les archives
            </Link>
            <Link
              href={bl.scan_chemin ? `/livraisons/${bl.id}` : `/impression/bl/${bl.id}`}
              className="rounded-full bg-ink/5 px-5 py-2.5 text-[0.85rem] font-medium text-ink hover:bg-ink/10"
            >
              Consulter le BL
            </Link>
          </div>
        </div>
      </Reveler>
    );
  }

  // ⚠️ Garde-fou : le scan signé fait foi, plus de modification
  if (bl.scan_chemin) {
    return (
      <Reveler>
        <header className="pt-8 md:pt-14">
          <h1 className="font-display text-[2.4rem] font-semibold tracking-[-0.045em]">
            BL verrouillé<br />
            <span className="text-ink-faint">{bl.numero}</span>
          </h1>
        </header>
        <div className="mt-8 rounded-2xl bg-amber/10 px-5 py-4 text-[0.9rem] text-amber">
          <p className="font-medium">Le scan signé de ce bon de livraison est joint.</p>
          <p className="mt-1 text-[0.85rem]">
            Il ne peut plus être modifié ni réimprimé. Pour corriger une livraison, archivez ce BL
            et créez-en un nouveau.
          </p>
          <div className="mt-4 flex gap-2">
            <Link
              href={`/livraisons/${bl.id}`}
              className="rounded-full bg-ink px-5 py-2.5 text-[0.85rem] font-medium text-white hover:bg-navy-deep"
            >
              Voir le scan
            </Link>
          </div>
        </div>
      </Reveler>
    );
  }

  const produitsDispo = produits.filter((p) => p.actif);

  return (
    <>
      <Reveler>
        <header className="pt-8 md:pt-14">
          <h1 className="font-display text-[2.4rem] font-semibold tracking-[-0.045em]">
            Modifier le BL<br />
            <span className="text-ink-faint">{bl.numero}</span>
          </h1>
        </header>
      </Reveler>
      <Reveler delai={90}>
        <div className="mt-8">
          <FormulaireBL
            clients={clients}
            contacts={contacts}
            produits={produitsDispo}
            equipements={equipements}
            machines={machines}
            emetteur="Michel AMADOS"
            blId={bl.id}
            initialValues={{
              clientId: bl.client_id,
              contactNoms: bl.contact_noms ?? "",
              contactDetails: bl.contact_details ?? "",
              lignes: bl.lignes.map((l) => ({
                produit_id: l.produit_id,
                quantite: l.quantite,
                machine_id: l.machine_id,
              })),
              signature: bl.signature_client,
            }}
          />
        </div>
      </Reveler>
    </>
  );
}