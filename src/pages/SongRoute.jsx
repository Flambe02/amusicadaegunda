import { lazy } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import Home from './Home';
import { useInterfaceKind } from '@/hooks/useInterface';
import { isSongEntry } from '@/lib/songEntry';

const SongPage = lazy(() => import('./Song'));

/**
 * `/musica/:slug` hors interface grand écran : le feed plein écran quand un téléphone
 * arrive directement sur la chanson, la fiche dans tous les autres cas.
 */
export default function SongRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const { slug } = useParams();
  const isMobile = useInterfaceKind() === 'mobile';

  if (!isMobile || !isSongEntry(location)) return <SongPage />;

  return (
    <Home
      key={slug}
      entrySlug={slug}
      // Chanson absente du catalogue : la fiche prend le relais (« não encontrada »).
      // Une navigation sans état lui donne sa propre clé : ce n'est plus une arrivée.
      onEntryMissing={() => navigate(location.pathname, { replace: true, state: null })}
    />
  );
}
