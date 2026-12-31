// Which pushed screens are drawn dark in both color schemes (fx/screen-enter). Pure, so the node tests load it.

/**
 * The live room sits on a photo stage and is always dark. The agency screens wait for their own light pass (they
 * are being reworked in another branch), and Asistan merkezi with them: it is built from their parts, whose words
 * are white (on the light theme's white cards her figures couldn't be read; owners, 18 Dec 2026).
 * Sıralama is the owners' neon night (23 Nov 2026).
 */
const ALWAYS_DARK = /^(oda|ajans|asistan|siralama)(\/|$)/;
/**
 * A call (and "Jetonun hazır" after one) and Hemen Tanış are full-screen calls, so they are dark too, but only while calls exist: without them
 * (lib/live oneOnOneOpen) the same routes show the "Yakında" placeholder, which follows the app's theme like
 * /eslesme does (gorsel-22 g).
 */
const CALL_SCREENS = /^(arama|tanis|jeton-hazir)(\/|$)/;

export const isDarkRoute = (route: string, callsOn: boolean) => ALWAYS_DARK.test(route) || (callsOn && CALL_SCREENS.test(route));
