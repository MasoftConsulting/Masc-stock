"use client";

import { useActionState, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useSuccesAction } from "@/components/toasts";
import { ACCEPT_SCAN } from "@/lib/scan-bl";
import { joindreScanBLAction, type EtatBL } from "./actions";

function BoutonEnvoyer({ remplacement }: { remplacement: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-full bg-ink px-5 py-2.5 text-[0.85rem] font-medium text-white transition-colors hover:bg-navy-deep disabled:opacity-50"
    >
      {pending ? "Envoi…" : remplacement ? "Remplacer le scan" : "Joindre le scan"}
    </button>
  );
}

/**
 * Envoi du scan du BL signé. Le premier envoi verrouille le BL (plus
 * d'impression ni de modification) : on demande confirmation.
 */
export function FormulaireScanBL({
  id,
  numero,
  remplacement = false,
}: {
  id: string;
  numero: string;
  remplacement?: boolean;
}) {
  const [etat, action] = useActionState<EtatBL, FormData>(joindreScanBLAction, {});
  const formulaire = useRef<HTMLFormElement>(null);
  useSuccesAction(etat, () => formulaire.current?.reset());

  return (
    <form
      ref={formulaire}
      action={action}
      onSubmit={(e) => {
        const message = remplacement
          ? `Remplacer le scan du BL ${numero} ?\nL'ancien fichier sera supprimé.`
          : `Joindre ce scan au BL ${numero} ?\n\n` +
            "Le BL ne pourra plus être réimprimé ni modifié : seul le scan signé restera consultable.";
        if (!window.confirm(message)) e.preventDefault();
      }}
      className="flex flex-col gap-3 sm:flex-row sm:items-center"
    >
      <input type="hidden" name="id" value={id} />
      <input
        type="file"
        name="scan"
        accept={ACCEPT_SCAN}
        required
        className="min-w-0 flex-1 text-[0.85rem] text-ink-soft file:mr-3 file:rounded-full file:border-0 file:bg-ink/5 file:px-4 file:py-2 file:text-[0.82rem] file:font-medium file:text-ink hover:file:bg-ink/10"
      />
      <BoutonEnvoyer remplacement={remplacement} />
      {etat.erreur && (
        <p className="text-[0.82rem] text-rouille sm:basis-full">{etat.erreur}</p>
      )}
    </form>
  );
}
