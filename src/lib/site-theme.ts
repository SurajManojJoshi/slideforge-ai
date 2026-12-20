/** localStorage key for the colour mode chosen on the home page. The whole site follows it, the studio included. */
export const SITE_THEME_KEY = "sf-site-theme";

/**
 * Runs in <head> before the first paint, so a saved dark choice never flashes white. Kept tiny and dependency-free;
 * it only ever writes the literal "dark" to <html data-theme>.
 */
export const SITE_THEME_BOOT = `try{if(localStorage.getItem("${SITE_THEME_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;
