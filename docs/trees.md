# Trees and sorting

Both views use `TreeNode[]` from `src/trees/types.ts` and the selected root graph folders from `src/trees/fsTree.ts`.

## Filesystem scan and root selection

`buildFsTree()` asks Logseq's Electron `readdir` IPC for graph paths, normalizes returned strings or path objects, discovers root folders, and builds a physical tree from files in selected roots. Loose files at the graph root are omitted. Root folder choices are stored per graph in `State.folderSelections`; `logseq`, `.git`, `.obsidian`, and `node_modules` start unchecked. The scan runs on tree refresh, so newly added root folders appear in settings.

`resolvePageIdentities()` queries the graph's `:block/file` → `:file/path` relation and maps file paths to `:block/name`. This preserves Logseq's preferred `title::` identity and handles physical subfolders without adding them to the page namespace. Both Name and Date leaves use that identity for navigation and highlighting; labels and namespace grouping still come from filenames. Paths are normalized against the graph root, and the mapping is rebuilt on refresh rather than cached across graphs.

`fileToPage()` supplies a filename fallback for canonical `pages/*.md` and `journals/*.md` files; journals use the configured preferred date format. Other Markdown files navigate as pages only when the database indexes them. `canonicalPage` remains a separate flag based on the physical root folder, so noncanonical rename/delete operations still use filesystem APIs.

## Name view

`pagesFromFiles()` keeps Markdown leaves and physical folders, then splits `___` filename namespaces. `namespaceParts()` limits the number of parent namespace folders. At depth `0`, the namespace path appears in the leaf label. At depth `1`, extra namespace components share the first parent label, such as `Note/Guidance`; the leaf is `Quick Start`.

A page that is also a namespace parent is represented by one row containing both its page identity and child namespaces. Selecting its name opens the page; the separate arrow button expands or collapses its children. Physical page paths remain attached to the row for file actions, while the namespace key tracks expansion state.

When filesystem IPC is unavailable, `pagesFromApi()` builds a page-name tree from `Editor.getAllPages()` using `/` namespace separators. It has no physical-folder data.

## Date view

`addModifiedTimes()` fetches and caches filesystem times; Name requests visible leaves, while Date requests all selected files so it can sort them. Refresh, graph changes, and DB changes clear the cache.

`dateTree()` flattens physical folders. Files newer than the hour cutoff go into local `dd/mm/yy hh:00` folders. Other files within the week window use `dd/mm/yy` folders. Earlier files go into `Older files`. The cutoffs are recalculated on tree load or refresh. Namespace grouping remains optional inside each date folder.

Date folders sort newest first. Within folders, `contents` sorts first, then names beginning with `_`; other file leaves are ordered by modification time. The visible timestamp is formatted in local system time as `dd/mm/yy hh:mm`.

## Rendering

`src/render.ts` turns pages and files into rows, adds the timestamp column when enabled, and highlights the current page or its highest visible collapsed parent. A tooltip is populated only when a label overflows. A namespace row can also be a page: its label opens the page, and its arrow controls expansion. Physical, noncanonical rows are marked as filesystem sources; virtual namespace and date folders are not valid drag-and-drop destinations.
