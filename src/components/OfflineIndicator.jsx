import { useOnline } from '@/hooks/useOnline';

/**
 * Pastille « Sem internet », au-dessus de la barre du bas : elle ne couvre aucun titre.
 * Le feed et O Palco ont leur propre message : elle s'efface.
 */
export default function OfflineIndicator() {
  if (useOnline()) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed left-1/2 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-black/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md [body:has([data-feed-offline],[data-palco])_&]:hidden"
    >
      <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
      Sem internet
    </div>
  );
}
