import { readFile, writeFile } from "node:fs/promises";
import pages from "./src/site.json" with { type: "json" };

const routes = new Map([
    ["/", "home"], ["/privacy", "privacy"], ["/terms", "terms"], ["/cookies", "cookies"],
    ["/contact", "contact"], ["/auth/google/callback", "callback"], ["/thanks", "thanks"]
]);
const indexed = ["/", "/privacy", "/terms", "/cookies", "/contact"];

function origin(value) {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash || /[&"<>]/.test(url.host)) {
        throw new Error("PUBLIC_URL must be an HTTP(S) origin");
    }
    return url.origin;
}

function filename(path) {
    if (path === "/") return "index.html";
    return (routes.get(path) ?? "404") + ".html";
}

function escape(text) {
    return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function head(html, base, path) {
    const [title, description] = pages[routes.get(path) ?? "missing"].pl.map(escape);
    const visible = indexed.includes(path);
    const tags = [
        '<title>' + title + '</title>',
        '<meta name="description" content="' + description + '">',
        '<meta name="robots" content="' + (visible ? "index,follow" : "noindex,nofollow") + '">'
    ];
    if (visible) {
        tags.push(
            '<link rel="canonical" href="' + base + path + '">',
            '<meta property="og:url" content="' + base + path + '">',
            '<meta property="og:type" content="website">',
            '<meta property="og:locale" content="pl_PL">',
            '<meta property="og:site_name" content="Fitness-Tech">',
            '<meta property="og:title" content="' + title + '">',
            '<meta property="og:description" content="' + description + '">',
            '<meta property="og:image" content="' + base + '/share.jpg">',
            '<meta property="og:image:width" content="1200">',
            '<meta property="og:image:height" content="630">',
            '<meta property="og:image:type" content="image/jpeg">',
            '<meta property="og:image:alt" content="Fitness-Tech. Dziennik treningów i diety. Hantel i czerwone jabłko.">',
            '<meta name="twitter:card" content="summary_large_image">'
        );
    }
    const fallback = path === "/404" ? '<main><h1>404 · Nie znaleziono strony</h1><a href="/">Wróć do aplikacji</a></main>' : "";
    return html.replace(/<title>.*?<\/title>/, () => tags.join("\n    "))
        .replace('<div id="root"></div>', '<div id="root">' + fallback + '</div>');
}

function discovery(base) {
    const entries = indexed.map(path => "    <url><loc>" + base + path + "</loc></url>");
    return {
        "/robots.txt": [
            "User-agent: *", "Disallow: /api/", "Disallow: /engine/", "Disallow: /actuator/",
            "Disallow: /swagger-ui/", "Disallow: /v3/", "", "Sitemap: " + base + "/sitemap.xml", ""
        ].join("\n"),
        "/sitemap.xml": [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, '</urlset>', ""
        ].join("\n")
    };
}

export async function buildPages() {
    const base = origin(process.env.PUBLIC_URL || "http://localhost:8080");
    const html = await readFile("dist/index.html", "utf8");
    for (const path of [...routes.keys(), "/404"]) {
        await writeFile("dist/" + filename(path), head(html, base, path));
    }
    for (const [path, content] of Object.entries(discovery(base))) {
        await writeFile("dist" + path, content);
    }
}

function middleware(server, development) {
    const base = origin(process.env.PUBLIC_URL || "http://localhost:" + (server.config.server.port || 5173));
    const files = discovery(base);
    server.middlewares.use(async (req, res, next) => {
        if (!req.url || !["GET", "HEAD"].includes(req.method)) return next();
        const path = req.url.split("?")[0].replace(/\/$/, "") || "/";
        if (Object.hasOwn(files, path)) {
            if (!development) return next();
            res.setHeader("Content-Type", path.endsWith(".xml") ? "application/xml" : "text/plain");
            return res.end(files[path]);
        }
        if (/^\/(api|engine|@vite|@id|@fs|src|node_modules|assets|data)\//.test(path)) return next();
        if (path === "/@react-refresh" || /^\/(?:favicon(?:-32)?|icon-192|icon-512|apple-touch-icon|manifest|share|sw)\./.test(path)) return next();
        const key = path === "/index.html" ? "/" : path.replace(/^\/(privacy|terms|cookies|contact)\.html$/, "/$1");
        if (!routes.has(key) && /\.[^/]+$/.test(path) && !req.headers.accept?.includes("text/html")) return next();
        try {
            const route = routes.has(key) ? key : "/404";
            const html = development ?
                head(await server.transformIndexHtml("/index.html", await readFile("index.html", "utf8")), base, route) :
                await readFile("dist/" + filename(route), "utf8");
            res.statusCode = route === "/404" ? 404 : 200;
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(html);
        } catch (error) {
            next(error);
        }
    });
}

export function publicPages() {
    return {
        name: "fitness-tech-public-pages",
        configureServer(server) { middleware(server, true); },
        configurePreviewServer(server) { middleware(server, false); }
    };
}
