export const MIN_SIDEBAR_WIDTH = 240;
export const MAX_SIDEBAR_WIDTH = 1600;

export function sidebarWidth(value: number, viewport: number): number {
  const maximum = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, viewport - 320));
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(maximum, value)));
}

/** Replace Logseq 0.10.x's 460px-capped handle, without modifying Logseq. */
export function initSidebarWidth(initial: number, save: (width: number) => void) {
  const host = (window.top?.document ?? document);
  const win = host.defaultView!;
  const root = host.documentElement;
  const original = root.style.getPropertyValue("--ls-left-sidebar-width");
  const priority = root.style.getPropertyPriority("--ls-left-sidebar-width");
  const inherited = parseFloat(win.getComputedStyle(root).getPropertyValue("--ls-left-sidebar-width")) || 246;
  let preferred = initial || inherited;
  let drag: { x: number; width: number; pointer: number } | undefined;
  const handle = host.createElement("div");
  handle.className = "fe-sidebar-resizer";
  handle.tabIndex = 0;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-label", "Resize File Explorer sidebar");
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-valuemin", String(MIN_SIDEBAR_WIDTH));
  handle.setAttribute("aria-valuemax", String(MAX_SIDEBAR_WIDTH));
  root.classList.add("fe-sidebar-width-enabled");

  const apply = () => {
    const width = sidebarWidth(preferred, win.innerWidth);
    root.style.setProperty("--ls-left-sidebar-width", `${width}px`);
    handle.setAttribute("aria-valuenow", String(width));
  };
  const mount = () => {
    const sidebar = host.querySelector("#left-sidebar");
    if (sidebar && handle.parentElement !== sidebar) sidebar.appendChild(handle);
  };
  const finish = () => {
    if (!drag) return;
    drag = undefined;
    root.classList.remove("fe-sidebar-resizing");
    save(preferred);
  };
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    drag = { x: event.clientX, width: sidebarWidth(preferred, win.innerWidth), pointer: event.pointerId };
    handle.setPointerCapture(event.pointerId);
    root.classList.add("fe-sidebar-resizing");
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    preferred = sidebarWidth(drag.width + event.clientX - drag.x, win.innerWidth);
    apply();
  });
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("lostpointercapture", finish);
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    preferred = sidebarWidth(preferred + (event.key === "ArrowRight" ? 20 : -20), win.innerWidth);
    apply();
    save(preferred);
  });
  const observer = new MutationObserver(mount);
  observer.observe(host.body, { childList: true, subtree: true });
  win.addEventListener("resize", apply);
  mount();
  apply();
  return {
    setWidth(width: number) { preferred = width || inherited; apply(); },
    destroy() {
      observer.disconnect();
      win.removeEventListener("resize", apply);
      root.classList.remove("fe-sidebar-width-enabled", "fe-sidebar-resizing");
      handle.remove();
      if (original) root.style.setProperty("--ls-left-sidebar-width", original, priority);
      else root.style.removeProperty("--ls-left-sidebar-width");
    },
  };
}
