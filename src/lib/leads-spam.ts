// Pedidos de demo que son spam: avisos falsos de dominios («domains@search-<nuestra marca>.app»),
// ofertas de SEO y similares. Se descartan sin guardarlos (el bot ve «listo» igual). Puro.

/** Nuestros dominios: un mail o una web con la marca en otro dominio es una imitación. */
const OWN_DOMAINS = new Set(["turniasalud.app", "turniasalud.com", "turniasalud.com.ar", "turniasalud.vercel.app"]);
const BRAND = /turnia/i;
/** Casillas que mandan avisos automáticos, nunca un consultorio pidiendo una demo. */
const ROBOT_INBOX = /^(domains?|domain-?(service|registration|notice)s?|seo|backlinks?|webmaster|search|listings?|registration|no-?reply|mailer-daemon)$/i;
const SPAM_TEXT =
  /\b(domain (name )?(registration|expir\w*|renewal|listing|notice)|search engine (submission|registration|listing)|seo (services?|agency|ranking|strateg\w*|packages?|experts?|optimi[sz]ation)|search index|search engines|(web|online) search results|backlinks?|guest post|link building|crypto|bitcoin|casino|forex|viagra|cialis|loan offer)\b/i;

/** Lo agrega el formulario al enviarse desde el navegador. Un bot que manda el pedido sin abrir la página no lo trae. */
export const BROWSER_FIELD = "enviado_desde";
export const BROWSER_VALUE = "navegador";

/** Texto mal codificado («Cl\uFFFDnica»): un navegador manda siempre UTF-8, esto solo lo hace un bot. */
export const hasBrokenText = (values: Array<string | null | undefined>) => values.some((v) => v?.includes("\uFFFD"));

const domainOf = (email: string) => email.split("@")[1]?.toLowerCase().replace(/\.$/, "") ?? "";

/** ¿El dominio usa la marca sin ser nuestro? Ej.: search-turniasalud.app. */
export function impersonatesBrand(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return BRAND.test(h) && !OWN_DOMAINS.has(h);
}

export function looksLikeSpamLead(lead: { email?: string | null; nombre?: string | null; organizacion?: string | null; mensaje?: string | null; web?: string | null }): boolean {
  const email = lead.email?.trim().toLowerCase() ?? "";
  if (email) {
    const [local] = email.split("@");
    if (ROBOT_INBOX.test(local) || impersonatesBrand(domainOf(email))) return true;
  }
  if (lead.web) {
    try {
      if (impersonatesBrand(new URL(lead.web).hostname)) return true;
    } catch {
      /* una web inválida la rechaza su propia validación */
    }
  }
  const text = [lead.nombre, lead.organizacion, lead.mensaje].filter(Boolean).join(" ");
  return SPAM_TEXT.test(text);
}
