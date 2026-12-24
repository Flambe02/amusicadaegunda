/**
 * Tablette tactile tenue en PORTRAIT : elle reçoit la version mobile, agrandie.
 *
 * La page est mise en page sur 600 px de large et agrandie à la taille de l'écran
 * (balise viewport). Toutes les règles « moins de 768 px » — CSS, feed, barre du bas —
 * s'appliquent donc telles quelles. En paysage, la largeur réelle revient et la tablette
 * reçoit le grand écran (voir interfaceRule.js).
 *
 * Le texte de cette fonction est recopié dans index.html au build (plugin amds-boot), pour
 * agir avant le premier affichage ; scripts/generate-stubs.cjs le reprend dans les pages
 * statiques. ⚠️ Elle doit donc rester AUTONOME et sans syntaxe récente, comme detectInterface.
 *
 * Pendant un karaokê (`hold`), une rotation ne change pas d'interface : le lecteur
 * serait démonté. Elle est appliquée à la fermeture (`release`).
 *
 * Sans effet : téléphone, souris ou pavé tactile comme pointeur principal, app native,
 * TV, `?ui=bigscreen`, admin.
 */
export function installTabletViewport(win) {
  var WIDTH = 600;
  var HELD_LANDSCAPE_WIDTH = 760; // toujours sous 768 : la version mobile reste montée
  var MAX_RATIO = 1.95; // au-delà : fenêtre étroite d'un écran partagé
  var doc = win.document;
  var meta = doc.querySelector('meta[name="viewport"]');
  if (!meta || !win.matchMedia || /^\/admin(\/|$)/.test(win.location.pathname)) return;
  if (win.androidBridge || (win.Capacitor && win.Capacitor.isNativePlatform && win.Capacitor.isNativePlatform())) return;
  if (!win.matchMedia('(pointer: coarse)').matches) return;

  var natural = meta.getAttribute('content');
  var active = false;
  var holds = 0;

  var optedOut = function () {
    var search = win.location.search || '';
    if (/[?&](tv=1|ui=bigscreen)(&|$)/.test(search)) return true;
    try {
      return (win.localStorage.getItem('force-tv') === '1' && !/[?&]tv=(0|auto)/.test(search)) ||
        (win.localStorage.getItem('force-ui') === 'bigscreen' && !/[?&]ui=auto/.test(search));
    } catch (_error) {
      return false;
    }
  };
  // L'orientation de l'APPAREIL : le clavier d'Android réduit la hauteur de la page.
  var isPortrait = function () {
    var type = win.screen && win.screen.orientation && win.screen.orientation.type;
    return type ? type.indexOf('portrait') === 0 : win.matchMedia('(orientation: portrait)').matches;
  };
  var size = function () {
    var root = doc.documentElement;
    return { width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
  };
  var write = function (content) {
    if (meta.getAttribute('content') !== content) meta.setAttribute('content', content);
  };
  var scaled = function (width, real) {
    return 'width=' + width + ', initial-scale=' + (real / width).toFixed(4) + ', viewport-fit=cover';
  };

  var update = function () {
    var portrait = isPortrait();
    if (holds > 0) {
      // Karaokê en cours : même interface, seule la largeur suit l'écran.
      if (active) write('width=' + (portrait ? WIDTH : HELD_LANDSCAPE_WIDTH) + ', viewport-fit=cover');
      return;
    }
    var now = size();
    var fits = portrait && now.height / now.width <= MAX_RATIO && !optedOut();
    if (active) {
      if (fits) return;
      active = false;
      write(natural);
    } else if (fits && now.width > 640) {
      active = true;
      write(scaled(WIDTH, now.width));
    }
  };

  win.__AMDS_VIEWPORT__ = {
    hold: function () { holds += 1; },
    release: function () { holds = Math.max(0, holds - 1); update(); },
  };
  win.addEventListener('resize', update);
  win.addEventListener('orientationchange', update);
  update();
}

/** Garde l'interface actuelle tant que la fonction renvoyée n'est pas appelée. */
export function holdTabletViewport() {
  const viewport = typeof window !== 'undefined' ? window.__AMDS_VIEWPORT__ : null;
  viewport?.hold();
  return () => viewport?.release();
}
