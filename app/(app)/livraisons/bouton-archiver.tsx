"use client";

import { useFormStatus } from "react-dom";
import { archiverBLAction } from "./actions";

function BoutonSubmit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-full px-3 py-1.5 text-[0.8rem] text-rouille hover:bg-rouille/10 transition-colors disabled:opacity-50"
    >
      {pending ? "Archivage…" : "Archiver"}
    </button>
  );
}

export function BoutonArchiverBL({ id }: { id: string }) {
  return (
    <form
      action={archiverBLAction}
      onSubmit={(e) => {
        const motif = window.prompt(
          "Archiver ce bon de livraison ?\n" +
          "Le stock sera remis à jour. Le BL restera consultable dans les archives.\n\n" +
          "Motif (optionnel) :",
          "",
        );
        if (motif === null) {
          e.preventDefault(); // Annulé
          return;
        }
        const input = (e.currentTarget as HTMLFormElement).elements.namedItem("motif") as HTMLInputElement;
        if (input) input.value = motif;
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="motif" value="" />
      <BoutonSubmit />
    </form>
  );
}