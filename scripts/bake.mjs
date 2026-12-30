// npm run bake [level number...]: works out how light falls in every level that changed (or in
// the levels you name), in both styles, into public/light, and takes the picture the level menu
// shows, into public/levels. Needs a real GPU: about three seconds a level.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const only = process.argv.slice(2).map(Number);
const dir = "public/light";
const server = await createServer({ server: { port: 5214 }, logLevel: "error" });
await server.listen();
const base = server.resolvedUrls.local[0];
const gpu = process.platform === "win32" ? ["--use-angle=d3d11"] : [];
const browser = await chromium.launch({ args: [...gpu, "--ignore-gpu-blocklist"] });
const index = JSON.parse(await readFile(`${dir}/index.json`, "utf8").catch(() => "{}"));

const newPage = async (settings) => {
  const context = await browser.newContext({ viewport: { width: 480, height: 300 } });
  if (settings)
    await context.addInitScript(
      (s) => localStorage.setItem("portal-game.v1", JSON.stringify({ settings: s })),
      settings,
    );
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(e));
  return page;
};
const save = async (file, url) => {
  const data = Buffer.from(url.split(",")[1], "base64");
  await mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  await writeFile(file, data);
  return `${(data.length / 1024).toFixed(0)} KB`;
};

/** What you see first in a level. */
async function picture(page, no) {
  await page.goto(`${base}?bot&level=${no}`);
  await page.waitForFunction(() => "game" in window);
  await page.addStyleTag({ content: "#subtitle, #hud, #fade { display: none !important }" });
  await page.evaluate(() => {
    window.game.hideGun(true);
    window.game.sim(60);
  });
  await page.waitForTimeout(350);
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/webp", 0.82);
  }, png);
}

const lab = await newPage();
await lab.goto(`${base}scripts/bake.html`);
await lab.waitForFunction(() => "bake" in window);
const levels = await lab.evaluate(() => window.levels);
await Promise.all(
  ["classic", "foldaway"].map(async (style) => {
    const page = await newPage({ style, colors: style === "classic" ? "classic" : "dusk" });
    for (const { no, file, key } of levels.filter((l) => l.style === style)) {
      if (only.length ? !only.includes(no) : index[file] === key) continue;
      const { url, mean } = await lab.evaluate(([s, n]) => window.bake(s, n), [style, no]);
      const size = await save(`${dir}/${file}.webp`, url);
      index[file] = key;
      await writeFile(`${dir}/index.json`, `${JSON.stringify(index, null, 2)}\n`);
      const shot = await save(`public/levels/${file}.webp`, await picture(page, no));
      console.log(`${no} ${file}: light ${size}, mean ${mean.toFixed(2)}, picture ${shot}`);
    }
  }),
);
await browser.close();
await server.close();
