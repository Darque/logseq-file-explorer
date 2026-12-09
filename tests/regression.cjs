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
const { moveFolders, moveFile } = require("../src/moveFile.ts");
const { rememberPanelScroll } = require("../src/panelScroll.ts");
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

  const destinationEntries = [
    graph + "/pages/archive/deep/other.md",
    graph + "/pages/source/current.md",
    graph + "/assets/unrelated/file.pdf",
    graph + "/pages-backup/wrong/file.md",
    graph + "/pages/Note___Virtual___Folder.md",
    { path: graph + "/pages/empty", isDirectory: true },
    graph + "/pages/../assets/escape.md",
  ];
  assert.deepEqual(moveFolders(destinationEntries, graph, "pages/source/current.md"),
    ["pages/archive", "pages/archive/deep", "pages/empty"]);
  assert.deepEqual(moveFolders(destinationEntries, graph, "__page/virtual"), []);
  let moved;
  let destinationExists = false;
  window.top.apis.doAction = async ([action, from, to]) => {
    if (action === "readdir") return destinationEntries;
    if (action === "stat") return destinationExists ? { size: 10 } : null;
    if (action === "rename") { moved = [from, to]; return undefined; }
    throw new Error("Unexpected IPC " + action);
  };
  await assert.rejects(moveFile(graph, "pages/source/current.md", "assets/unrelated"), /same root/);
  assert.equal(moved, undefined);
  destinationExists = true;
  await assert.rejects(moveFile(graph, "pages/source/current.md", "pages/archive"), /already exists/);
  assert.equal(moved, undefined);
  destinationExists = false;
  await moveFile(graph, "pages/source/current.md", "pages/archive");
  assert.deepEqual(moved, [graph + "/pages/source/current.md", graph + "/pages/archive/current.md"]);
  logseq.App.getCurrentGraph = async () => ({ path: "/different/graph" });
  await assert.rejects(moveFile(graph, "pages/source/current.md", "pages/archive"), /Graph changed/);

  // Exercise the move against disposable disk files as well as the IPC mocks above.
  const disk = require("node:fs/promises");
  const os = require("node:os");
  const tempGraph = await disk.mkdtemp(require("node:path").join(os.tmpdir(), "explorer-move-"));
  try {
    await disk.mkdir(tempGraph + "/pages/archive", { recursive: true });
    await disk.mkdir(tempGraph + "/assets/reference", { recursive: true });
    const content = "title:: Example title\n\n- Preserve this content\n";
    await disk.writeFile(tempGraph + "/pages/Note___Example.md", content);
    await disk.writeFile(tempGraph + "/pages/archive/seed.md", "- Destination\n");
    await disk.writeFile(tempGraph + "/assets/reference/seed.txt", "asset\n");
    logseq.App.getCurrentGraph = async () => ({ path: tempGraph });
    window.top.apis.doAction = async ([action, from, to]) => {
      if (action === "readdir") {
        const files = await disk.readdir(from, { recursive: true, withFileTypes: true });
        return files.filter(e => e.isFile()).map(e => require("node:path").join(e.parentPath, e.name));
      }
      if (action === "stat") return disk.stat(from).catch(() => null);
      if (action === "rename") return disk.rename(from, to);
      throw new Error("Unexpected IPC " + action);
    };
    await moveFile(tempGraph, "pages/Note___Example.md", "pages/archive");
    assert.equal(await disk.readFile(tempGraph + "/pages/archive/Note___Example.md", "utf8"), content);
    assert.equal(await disk.stat(tempGraph + "/pages/Note___Example.md").catch(() => null), null);
  } finally { await disk.rm(tempGraph, { recursive: true, force: true }); }

  // Model asynchronous provideUI replacement: old list removal, new list, scroll events.
  let currentList;
  let onMutation;
  let onScroll;
  let disconnected = false;
  global.MutationObserver = class {
    constructor(callback) { onMutation = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  };
  const host = {
    body: {}, querySelector: () => currentList,
    addEventListener: (_type, callback) => { onScroll = callback; },
    removeEventListener: (_type, callback) => { assert.equal(callback, onScroll); },
  };
  const list = (key, top = 0) => ({
    scrollTop: top, matches: () => true,
    closest: () => ({ dataset: { scrollKey: key } }),
  });
  currentList = list("graph-A/name");
  const memory = rememberPanelScroll(host);
  currentList.scrollTop = 840;
  onScroll({ target: currentList });
  memory.capture();
  currentList = list("graph-A/name");
  onMutation();
  assert.equal(currentList.scrollTop, 840, "page selection must retain list position");
  currentList = list("graph-A/date"); onMutation();
  assert.equal(currentList.scrollTop, 0);
  currentList.scrollTop = 360; onScroll({ target: currentList });
  currentList = list("graph-B/name"); onMutation();
  assert.equal(currentList.scrollTop, 0, "do not reuse another graph's scroll");
  currentList = list("graph-A/name"); onMutation();
  assert.equal(currentList.scrollTop, 840);
  currentList = list("graph-A/date"); onMutation();
  assert.equal(currentList.scrollTop, 360);
  memory.destroy(); assert.ok(disconnected);
  console.log("Passed: page identity, sidebar width, scroll restoration, scoped move destinations, collision and graph-change protection.");
})().catch(error => { console.error(error); process.exitCode = 1; });
