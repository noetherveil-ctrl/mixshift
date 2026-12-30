import { readFile, writeFile, mkdir } from "node:fs/promises";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/app.mjs"],
  write: false,
  bundle: true,
  target: "es2022",
  minify: true,
  charset: "utf8",
  loader: { ".csv": "text" },
});
let css = await readFile("src/styles.css", "utf8"),
  attribution = "";
for (const family of ["space-grotesk", "jetbrains-mono"]) {
  const dir = "node_modules/@fontsource-variable/" + family;
  const file = await readFile(`${dir}/files/${family}-latin-wght-normal.woff2`);
  css += `@font-face{font-family:${family};font-weight:300 700;src:url(data:font/woff2;base64,${file.toString("base64")}) format("woff2")}`;
  attribution += "\n" + (await readFile(dir + "/LICENSE", "utf8"));
}
const html = (await readFile("src/index.html", "utf8"))
  .replace("/* STYLE */", () => css)
  .replace("/* SCRIPT */", () =>
    outputFiles[0].text.replace(/<\/script/gi, "<\\/script"),
  )
  .replace("<!-- LICENSES -->", () => "<!--" + attribution + "-->");
for (const dir of process.argv.includes("--snapshot")
  ? ["dist", "docs"]
  : ["dist"]) {
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/index.html`, html);
}
