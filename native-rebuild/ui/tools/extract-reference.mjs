// Build-time source extraction. Not loaded by the UI; never writes to history.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const history = "H:/refactor/history/lume1.0.1";
const panel =
  history + "/src/vscode-windhawk-ui/apps/vscode-windhawk-ui/src/app/panel";
const output = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(p, "utf8");
function block(source, name) {
  const m = source.match(
    new RegExp("(?:export )?const " + name + " = styled[^`]*`([\\s\\S]*?)`;"),
  );
  if (!m) throw Error(name);
  return m[1];
}
const source = read(panel + "/DesktopBeautyExperience.styles.ts");
const names = [
  "ModuleSearch",
  "SearchInput",
  "SearchClear",
  "MarketShell",
  "DesktopBeautyLayout",
  "WallpaperLibraryLayout",
  "SearchResultsLayout",
  "SearchResultsHead",
  "Pagination",
  "CardTitle",
  "CardMeta",
];
const material = read(panel + "/../capsuleMaterial.ts").match(
  /css`([\s\S]*?)`/,
)[1];
let css =
  "/* Extracted from original styled-components. Values retained; selectors renamed. */\n";
for (const name of names) {
  let content = block(source, name).replace("${capsuleMaterial}", material);
  if (name === "WallpaperLibraryLayout") content = content.replace(/&\.drag-over[^{}]*\{[^{}]*\}/g, "");
  for (const n of names) content = content.replaceAll("${" + n + "}", "." + n);
  if (content.includes("${")) throw Error("Unresolved " + name);
  css += "." + name + " {" + content + "}\n";
}
const moduleSource = read(panel + "/ModuleCard.tsx");
for (const name of [
  "CardGrid",
  "Card",
  "OpenButton",
  "Title",
  "Description",
  "Toggle",
]) {
  let content = block(moduleSource, name)
    .replaceAll("${MEDIA_CARD_GRID.columnGap}", "clamp(22px, 1.7vw, 38px)")
    .replaceAll("${MEDIA_CARD_GRID.rowGap}", "clamp(34px, 2.35vw, 54px)")
    .replaceAll("${MEDIA_CARD_GRID.minWidth}", "clamp(260px, 18vw, 380px)")
    .replaceAll("${MEDIA_CARD_GRID.aspectRatio}", "16 / 9")
    .replace("${blackTexture}", "none");
  if (name === "Toggle") content = content.replace(/\.ant-switch[^{}]*\{[^{}]*\}/g, "");
  css += "." + name + " {" + content + "}\n";
}
css +=
  ".NavigationBackButton {" +
  block(
    read(panel + "/../components/NavigationBackButton.ts"),
    "NavigationBackButton",
  ) +
  "}\n";
fs.writeFileSync(output + "/reference.css", css);
// The shared title bar and its three icons are maintained directly in the UI.
fs.mkdirSync(output + "/assets/fonts", { recursive: true });
for (const [skin, fonts] of [
  ["Welfare", ["GeosansLight.ttf", "Ruthligos.ttf"]],
  ["Mond", ["Anurati.otf", "Quicksand.otf"]],
  ["Inside Dream", ["Allura.otf", "Futurist Fixed-width.ttf"]],
])
  for (const font of fonts)
    fs.copyFileSync(
      history +
        "/src/vscode-windhawk/widget-skins/" +
        skin +
        "/@Resources/Fonts/" +
        font,
      output + "/assets/fonts/" + font,
    );
console.log(
  "Extracted layout styles and six clock fonts.",
);
