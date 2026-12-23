import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { newsSource } from '@/lib/newsSource';
import { supabase } from '@/lib/supabase';

/**
 * « Leia a notícia: g1.globo.com ». Les listes ne chargent pas `news_url` (une colonne
 * absente ferait échouer toute la requête) : si la chanson ne la porte pas, elle est lue
 * ici, à part. Colonne absente, réseau coupé, pas de lien : rien n'est affiché.
 */
export default function NewsSourceLink({ song, className = '' }) {
  const [loaded, setLoaded] = useState(null); // { id, news_url }
  const id = song?.id;
  const known = song?.news_url !== undefined;

  useEffect(() => {
    if (known || !id) return undefined;
    let alive = true;
    Promise.resolve(supabase.from('songs').select('id,news_url').eq('id', id).maybeSingle())
      .then(({ data }) => { if (alive && data) setLoaded(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, [id, known]);

  const source = newsSource(known ? song : loaded?.id === id ? loaded : null);
  if (!source) return null;
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#FDE047] underline-offset-4 hover:underline ${className}`}
    >
      <ExternalLink className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      Leia a notícia: {source.label}
    </a>
  );
}
