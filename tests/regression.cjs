const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(result.outputText, filename);
};

const { buildFsTree } = require("../src/trees/fsTree.ts");
const { pagesFromFiles } = require("../src/trees/pagesTree.ts");
const { dateTree } = require("../src/modifiedTime.ts");
const { sidebarWidth } = require("../src/sidebarWidth.ts");
const { state } = require("../src/state.ts");
const graph = "/example/graph";
const paths = [
  "pages/Study___Example___original.md",
  "pages/subfolder/Note___Plain.md",
  "clippings/Study___Imported.md",
  "clippings/Unindexed.md",
];
global.logseq = {
  App: { getCurrentGraph: async () => ({ path: graph }) },
  DB: { datascriptQuery: async () => [
    [paths[0], "hls__example title"],
    [graph + "/" + paths[1], "note/plain"],
    [paths[2], "imported title"],
  ] },
};
global.window = { top: { apis: { doAction: async ([action]) => {
  assert.equal(action, "readdir");
  return paths.map(path => graph + "/" + path);
} } } };

const leaves = (nodes) => nodes.flatMap(node => node.isLeaf ? [node] : leaves(node.children || []));

(async () => {
  const files = await buildFsTree();
  const rows = leaves(files.tree);
  assert.equal(rows.find(n => n.path === paths[0]).pageName, "hls__example title");
  assert.equal(rows.find(n => n.path === paths[1]).pageName, "note/plain");
  assert.equal(rows.find(n => n.path === paths[2]).pageName, "imported title");
  assert.equal(rows.find(n => n.path === paths[3]).pageName, undefined);
  const nameTree = pagesFromFiles(files.tree);
  const titled = leaves(nameTree).find(n => n.path === paths[0]);
  assert.equal(titled.name, "original");
  assert.equal(titled.pageName, "hls__example title");
  assert.equal(titled.canonicalPage, true);
  assert.equal(leaves(nameTree).find(n => n.path === paths[2]).canonicalPage, false);
  assert.ok(nameTree.find(n => n.name === "pages").children.some(n => n.name === "Study"));
  for (const row of rows) row.modifiedAt = Date.now();
  assert.equal(leaves(dateTree(files.tree)).find(n => n.path === paths[0]).pageName, "hls__example title");

  logseq.DB.datascriptQuery = async () => [];
  const fallback = leaves((await buildFsTree()).tree);
  assert.equal(fallback.find(n => n.path === paths[1]).pageName, "Note/Plain");
  assert.equal(fallback.find(n => n.path === paths[3]).pageName, undefined);
  assert.equal(sidebarWidth(920, 1440), 920);
  assert.equal(sidebarWidth(2000, 2400), 1600);
  assert.equal(sidebarWidth(920, 800), 480);
  assert.equal(sidebarWidth(100, 1440), 240);
  state.load({ sidebarWidth: 920 });
  assert.equal(state.dump().sidebarWidth, 920);
  console.log("Passed: indexed title navigation, subfolders, Name/Date identity, unindexed files, sidebar limits and persistence.");
})().catch(error => { console.error(error); process.exitCode = 1; });
