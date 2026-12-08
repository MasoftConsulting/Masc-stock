import Link from "next/link";
import type { VueStock } from "@/lib/stock-interne";

/** Onglets « Consommables & imprimantes » / « Fournitures internes ». */
export function OngletsStock({ chemin, vue }: { chemin: string; vue: VueStock }) {
  const onglets: { vue: VueStock; href: string; libelle: string }[] = [
    { vue: "clients", href: chemin, libelle: "Consommables & imprimantes" },
    { vue: "interne", href: `${chemin}?stock=interne`, libelle: "Fournitures internes" },
  ];
  return (
    <div className="mt-8 flex flex-wrap gap-2">
      {onglets.map((o) => (
        <Link
          key={o.vue}
          href={o.href}
          className={`rounded-full px-5 py-2 text-[0.85rem] font-medium transition-all duration-500 ease-mass ${
            vue === o.vue
              ? "bg-ink text-white"
              : "bg-ink/5 text-ink-soft hover:bg-ink/10 hover:text-ink"
          }`}
        >
          {o.libelle}
        </Link>
      ))}
    </div>
  );
}
