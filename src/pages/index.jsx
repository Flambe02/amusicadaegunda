import Layout from "./Layout.jsx";
import { BrowserRouter as Router, Route, Routes, useLocation, Navigate, useParams, useNavigate } from 'react-router-dom';
import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import { ROUTES } from '@/config/routes';
import LoadingSpinner from '@/components/LoadingSpinner';
import { useDeepLinks } from '@/utils/deepLinks';
import { getInterface, isBigScreenUiEnabled } from '@/lib/interface';
import { readBigScreenEntry } from '@/lib/bigScreenEntry';
import { useInterfaceKind } from '@/hooks/useInterface';
import { SONG_ENTRY_STATE } from '@/lib/songEntry';

// Export PAGES pour backward compatibility avec Layout.jsx
export { PAGES } from '@/config/routes';

// ✅ SEO: Composant pour rediriger les anciennes URLs /chansons vers /musica
function LegacyChansonRedirect() {
    const { slug } = useParams();
    const target = slug ? `/musica/${slug}` : '/musica';
    return <Navigate to={target} replace state={slug ? SONG_ENTRY_STATE : undefined} />;
}

// Intercept Supabase auth hash tokens (password recovery, magic link, etc.)
// Supabase sends: /#access_token=...&type=recovery  →  redirect to /login
function AuthHashHandler() {
    const navigate = useNavigate();
    useEffect(() => {
        const hash = window.location.hash;
        if (hash && hash.includes('type=recovery')) {
            // Preserve the hash so Login/ProtectedAdmin can read the token
            navigate('/login' + hash, { replace: true });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}

// Android App Links : route l'app en interne quand Android/le widget ouvre
// une URL https://(www.)amusicadasegunda.com/... (voir src/utils/deepLinks.js).
function DeepLinkHandler() {
    const navigate = useNavigate();
    // Un lien ouvert dans l'app est une arrivée directe, comme sur le web.
    useDeepLinks((path) => navigate(path, { state: SONG_ENTRY_STATE }));
    return null;
}

// Adresse inconnue : page « não encontrada » (avant : écran noir).
const NotFound = lazy(() => import('./NotFound'));

// Interface grand écran (TV + ordinateur) : la même app que sur la box, chargée à part.
const BigScreenApp = lazy(() => import('@/tv/TvApp'));
// Les routes qu'elle sert sur ordinateur. Toutes les autres (dont /apprendre) gardent
// leur page actuelle.
const BIG_SCREEN_SONG = /^\/musica\/([^/]+)\/?$/;
const isBigScreenRoute = (pathname) => pathname === '/' || BIG_SCREEN_SONG.test(pathname);

// Create a wrapper component that uses useLocation inside the Router context
function PagesContent() {
    const location = useLocation();
    const gaTimer = useRef(null);

    // Ordinateur (un pointeur fin disponible, ≥ 900 px) : l'accueil et la fiche chanson passent par
    // l'interface grand écran, toujours (`?ui=legacy` est retiré).
    // `?ui=auto` oublie un `?ui=bigscreen` mémorisé. Jamais sur téléphone ; la box TV, elle, monte TvApp
    // directement (App.jsx).
    const interfaceKind = useInterfaceKind();
    // Relu quand l'interface change (tablette tournée), pas quand une fenêtre rétrécit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const bigScreenUi = useMemo(() => isBigScreenUiEnabled() && !getInterface().tv, [interfaceKind]);
    // Adresse d'arrivée : /musica/<slug>/ ouvre directement la fiche.
     
    const bigScreenWeb = useMemo(() => ({
        initialSlug: BIG_SCREEN_SONG.exec(window.location.pathname)?.[1] || null,
        // /?abrir=catalogo|buscar|festa|ajustes : écran à ouvrir en arrivant (barre du
        // haut des autres pages).
        initialEntry: window.location.pathname === '/' ? readBigScreenEntry() : null,
    }), [interfaceKind]);

    // Le grand écran change l'adresse sans passer par le routeur : quand une tablette passe
    // en portrait, la version mobile s'ouvre sur la même chanson.
    const navigate = useNavigate();
    const previousKind = useRef(interfaceKind);
    useEffect(() => {
        if (previousKind.current === interfaceKind) return;
        previousKind.current = interfaceKind;
        const { pathname, search } = window.location;
        if (interfaceKind === 'mobile' && pathname !== location.pathname) {
            navigate(pathname + search, { replace: true, state: SONG_ENTRY_STATE });
        }
    }, [interfaceKind, location.pathname, navigate]);

    useEffect(() => {
        if (typeof window.gtag !== 'function') return;
        // Debounce 300ms pour éviter les doublons sur rapid back/forward
        clearTimeout(gaTimer.current);
        gaTimer.current = setTimeout(() => {
            window.gtag('event', 'page_view', {
                page_path: location.pathname + location.search,
                page_title: document.title,
            });
        }, 300);
        return () => clearTimeout(gaTimer.current);
    }, [location]);

    // Reset du scroll a chaque changement de route. React Router conserve la position
    // precedente : sans ca, ouvrir une fiche depuis le bas de la home y atterrit au
    // milieu de la page. Le shell mobile scrolle dans #mobile-scroll (Layout.jsx) et
    // non dans window, donc les deux conteneurs doivent etre remis a zero.
    // On ne touche a rien quand l'URL porte un hash (ancre, token Supabase).
    useEffect(() => {
        if (window.location.hash) return;
        window.scrollTo(0, 0);
        document.getElementById('mobile-scroll')?.scrollTo(0, 0);
    }, [location.pathname]);

    // Admin routes use their OWN full-screen shell (AdminLayout inside
    // ProtectedAdmin/Admin). They must NOT be wrapped in the public <Layout>
    // (olive sidebar, branding card, countdown, mobile bottom nav). We split the
    // route tree here so the public shell is never mounted on /admin/*.
    const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

    if (bigScreenUi && interfaceKind === 'bigscreen' && isBigScreenRoute(location.pathname)) {
        return (
            <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#05070c' }} />}>
                <BigScreenApp web={bigScreenWeb} />
            </Suspense>
        );
    }

    if (isAdminRoute) {
        const AdminComponent = ROUTES.find((r) => r.path === '/admin')?.component;
        return (
            <Suspense fallback={<LoadingSpinner />}>
                <AuthHashHandler />
                <Routes>
                    <Route path="/admin/*" element={AdminComponent ? <AdminComponent /> : null} />
                </Routes>
            </Suspense>
        );
    }

    return (
        <Layout>
            <AuthHashHandler />
            <DeepLinkHandler />
            {/* ✅ PERFORMANCE: Suspense pour gérer le lazy loading des routes */}
            <Suspense fallback={<LoadingSpinner />}>
                <Routes>
                    {/* ✅ SEO: Redirections 301 legacy - DOIVENT ÊTRE EN PREMIER */}
                    <Route path="/chansons" element={<Navigate to="/musica" replace />} />
                    <Route path="/chansons/:slug" element={<LegacyChansonRedirect />} />

                    {/* ✅ SEO: Redirection 301 pour /home → / (évite duplication de contenu) */}
                    <Route path="/home" element={<Navigate to="/" replace />} />

                    {/* Pages retirées : vers la liste de toutes les músicas, par date (comme les pages statiques) */}
                    <Route path="/calendar" element={<Navigate to="/musica" replace />} />
                    <Route path="/adventcalendar" element={<Navigate to="/musica" replace />} />

                    {/* ✅ SEO: Redirection 301 pour /playlist → /musica (single source of truth) */}
                    <Route path="/playlist" element={<Navigate to="/musica" replace />} />

                    {/* Admin is rendered above, outside the public Layout */}
                    {ROUTES.filter((route) => route.path !== '/admin').map((route) => (
                        <Route
                            key={route.path}
                            path={route.path}
                            element={<route.component />}
                        />
                    ))}

                    {/* Toute autre adresse (doit rester la dernière) */}
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </Suspense>
        </Layout>
    );
}

export default function Pages() {
    return (
        <Router>
            <PagesContent />
        </Router>
    );
}
