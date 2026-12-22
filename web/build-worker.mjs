import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { buildPages } from "./public-pages.mjs";

await buildPages();
const excluded = new Set(["/404.html", "/thanks.html", "/callback.html", "/share.jpg", "/robots.txt", "/sitemap.xml"]);
const files = (await readdir("dist", { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile() && file.name !== "sw.js")
    .map(file => (file.parentPath + "/" + file.name).replaceAll("\\", "/").slice(4))
    .filter(path => !excluded.has(path)).sort();
const worker = await readFile("worker.js", "utf8");
const hash = createHash("sha256").update(worker);
for (const file of files) {
    hash.update(file).update(await readFile("dist" + file));
}
const name = "journal-" + hash.digest("hex").slice(0, 16);
const config = "const name = " + JSON.stringify(name) + ";\nconst files = " + JSON.stringify(files) + ";\n";
await writeFile("dist/sw.js", config + worker);
