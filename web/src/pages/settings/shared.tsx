import type { ReactNode } from "react";
import { PlusIcon } from "../../components/Icons";
import { Button } from "../../components/ui";

/** A simple card list used by the Settings sections: rows with an optional trailing action. */
export function RowList({ children }: { children: ReactNode }) {
  return <ul className="card divide-y divide-stone-100 overflow-hidden">{children}</ul>;
}

export function Row({ title, sub, trailing, onClick }: { title: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-bold text-ink">{title}</span>
        {sub && <span className="block truncate text-xs text-ink-faint">{sub}</span>}
      </span>
      {trailing}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 transition hover:bg-brand-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          {inner}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3">{inner}</div>
      )}
    </li>
  );
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button className="w-full sm:w-auto" onClick={onClick}>
      <PlusIcon className="h-4 w-4" />
      {label}
    </Button>
  );
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
