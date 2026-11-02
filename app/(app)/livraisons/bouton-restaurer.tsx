"use client";

import { useFormStatus } from "react-dom";
import { restaurerBLAction } from "./actions";

function BoutonSubmit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-full bg-jade/10 px-3 py-1.5 text-[0.8rem] text-jade hover:bg-jade/20 transition-colors disabled:opacity-50"
    >
      {pending ? "Restauration…" : "Restaurer"}
    </button>
  );
}

export function BoutonRestaurerBL({ id }: { id: string }) {
  return (
    <form
      action={restaurerBLAction}
      onSubmit={(e) => {
        if (!window.confirm(
          "Restaurer ce bon de livraison ?\nLe stock sera à nouveau déduit."
        )) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <BoutonSubmit />
    </form>
  );
}