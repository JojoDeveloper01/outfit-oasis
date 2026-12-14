import { defineMiddleware } from "astro:middleware";
import { getSecret } from "astro:env/server";
import { getSessionUser } from "@lib/auth";

export const onRequest = defineMiddleware(async (context, next) => {
    context.locals.user = await getSessionUser(context.cookies);

    // Guard on the matched route, not the raw URL, so encoded paths cannot skip it.
    const route = context.routePattern;
    const staffOnly = route === "/[lang]/dashboard" || route.startsWith("/[lang]/dashboard/");
    const loginOnly = route === "/[lang]/account" || route === "/[lang]/historical";
    const user = context.locals.user;
    if ((staffOnly && user?.user_type !== "staff") || (loginOnly && !user)) {
        const lang = ["en", "pt", "es"].includes(context.params.lang ?? "") ? context.params.lang : "en";
        return context.redirect(`/${lang}/`);
    }

    const response = await next();
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    if (getSecret("SITE_ENV") !== "prod") response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
});
