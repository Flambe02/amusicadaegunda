import { CATEGORY_DESCRIPTIONS, CATEGORY_REDIRECTS, categorySeoTitle } from '@/lib/seoText';
import { useState, useEffect } from 'react';
import { useParams, Link, Navigate } from 'react-router-dom';
import { Song } from '@/api/entities';
import { useSEO } from '../hooks/useSEO';
import { Helmet } from 'react-helmet-async';
import { Tag, Music } from 'lucide-react';
import { displaySubtitle } from '@/lib/seoText';

const CATEGORY_LABELS = {
  internacional: 'Internacional',
  midia: 'Mídia',
  cidades: 'Cidades',
  economia: 'Economia',
  energia: 'Energia', // retirée : redirige vers « cidades » une fois vide
  esporte: 'Esporte',
  cultura: 'Cultura',
  outros: 'Outros',
  saude: 'Saúde',
  policia: 'Polícia',
  politica: 'Política',
  seguranca: 'Segurança',
  tecnologia: 'Tecnologia',
  gastronomia: 'Gastronomia',
};

// Related categories — 2-3 adjacent topics per category
const RELATED_CATEGORIES = {
  politica: ['midia', 'policia', 'internacional'],
  internacional: ['politica', 'midia', 'economia'],
  midia: ['politica', 'cultura', 'tecnologia'],
  saude: ['politica', 'tecnologia', 'outros'],
  esporte: ['cultura', 'internacional', 'outros'],
  cultura: ['midia', 'esporte', 'gastronomia'],
  cidades: ['politica', 'economia', 'seguranca'],
  economia: ['politica', 'internacional', 'cidades'],
  tecnologia: ['midia', 'economia', 'outros'],
  policia: ['politica', 'seguranca', 'outros'],
  seguranca: ['policia', 'politica', 'outros'],
  gastronomia: ['cultura', 'outros'],
  outros: ['cultura', 'politica'],
};

export default function Categoria() {
  const { slug } = useParams();
  const [songs, setSongs] = useState([]);
  const [loading, setLoading] = useState(true);

  // Catégorie retirée (energia) : une fois vide, sa page renvoie vers celle qui a reçu
  // ses chansons. Tant qu'elle en a encore (entre le déploiement et le reclassement en
  // base), elle s'affiche normalement.
  const successor = CATEGORY_REDIRECTS[slug] || null;
  const redirectTo = successor && !loading && songs.length === 0 ? successor : null;
  const label = CATEGORY_LABELS[slug] || slug;
  const description = CATEGORY_DESCRIPTIONS[slug] || `Paródias musicais da categoria ${label} — A Música da Segunda.`;

  useSEO({
    title: categorySeoTitle(slug, label),
    exactTitle: true,
    description,
    keywords: `música, paródia, ${label.toLowerCase()}, brasil, sátira musical`,
    url: `/categoria/${slug}`,
    type: 'website',
    robots: 'index, follow, max-video-preview:0',
    enabled: !redirectTo,
  });

  useEffect(() => {
    if (!slug || !CATEGORY_LABELS[slug]) {
      setLoading(false);
      return;
    }
    Song.list('-release_date').then(all => {
      setSongs((all || []).filter(s => s.category === slug));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [slug]);

  if (redirectTo) return <Navigate to={`/categoria/${redirectTo}`} replace />;

  if (!CATEGORY_LABELS[slug]) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <p className="text-white/50">Categoria não encontrada.</p>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <html lang="pt-BR" />
        <meta name="robots" content="index, follow, max-video-preview:0" />
      </Helmet>

      <div className="min-h-screen bg-[#0a0a0a] px-4 py-12 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {/* Badge */}
          <div className="mb-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.28em] text-white/70">
              <Tag className="h-3.5 w-3.5 text-[#FDE047]" />
              Categoria
            </span>
          </div>

          {/* Title */}
          <h1 className="text-4xl font-black tracking-tight text-white mb-3">{label}</h1>
          <p className="text-base text-white/55 mb-10 leading-relaxed">{description}</p>

          {/* Song list */}
          {loading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
              ))}
            </div>
          ) : songs.length === 0 ? (
            <p className="text-white/40">Nenhuma música nesta categoria ainda.</p>
          ) : (
            <ol className="space-y-3">
              {songs.map((song, i) => (
                <li key={song.id || song.slug}>
                  <Link
                    to={`/musica/${song.slug || ''}`}
                    className="flex items-center gap-4 rounded-xl border border-white/8 bg-white/4 px-5 py-4 transition hover:bg-white/8 hover:border-white/15"
                  >
                    <span className="text-sm font-mono text-white/30 w-6 text-right shrink-0">{i + 1}</span>
                    <Music className="h-4 w-4 text-[#FDE047] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{song.title}</p>
                      {song.subtitle && (
                        <p className="text-xs text-white/45 italic truncate">{displaySubtitle(song)}</p>
                      )}
                    </div>
                    {song.release_date && (
                      <span className="ml-auto text-xs text-white/30 shrink-0">
                        {new Date(song.release_date).getFullYear()}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ol>
          )}

          {/* Related categories */}
          {(RELATED_CATEGORIES[slug] || []).length > 0 && (
            <div className="mt-10 pt-8 border-t border-white/8">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/35 mb-3">Categorias relacionadas</p>
              <div className="flex flex-wrap gap-2">
                {(RELATED_CATEGORIES[slug] || []).map(rel => (
                  <Link
                    key={rel}
                    to={`/categoria/${rel}`}
                    className="inline-flex items-center rounded-full border border-white/12 bg-white/5 px-4 py-1.5 text-sm font-medium text-white/60 hover:bg-white/10 hover:text-white hover:border-white/25 transition"
                  >
                    {CATEGORY_LABELS[rel]}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Back link */}
          <p className="mt-8">
            <Link to="/musica" className="text-sm text-white/40 hover:text-white transition">
              ← Todas as músicas
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}
