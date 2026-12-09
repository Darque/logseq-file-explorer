const SCROLLER = "#fe-panel .monaco-list, #fe-panel .fe-settings";

/** Remember each graph/view separately, including across asynchronous provideUI replacement. */
export function rememberPanelScroll(host: Document) {
  const positions = new Map<string, number>();
  const mounted = new WeakSet<HTMLElement>();
  const keyOf = (element: HTMLElement) => element.closest<HTMLElement>("#fe-panel")?.dataset.scrollKey;
  const capture = () => {
    const element = host.querySelector<HTMLElement>(SCROLLER);
    const key = element && keyOf(element);
    if (element && key && mounted.has(element)) positions.set(key, element.scrollTop);
  };
  const restore = () => {
    const element = host.querySelector<HTMLElement>(SCROLLER);
    const key = element && keyOf(element);
    if (!element || !key || mounted.has(element)) return;
    element.scrollTop = positions.get(key) ?? 0;
    mounted.add(element);
  };
  const onScroll = (event: Event) => {
    const element = event.target as HTMLElement | null;
    if (!element?.matches?.(SCROLLER) || element.isConnected === false || !mounted.has(element)) return;
    const key = keyOf(element);
    if (key) positions.set(key, element.scrollTop);
  };
  host.addEventListener("scroll", onScroll, true);
  const observer = new MutationObserver(restore);
  observer.observe(host.body, { childList: true, subtree: true });
  restore();
  return {
    capture,
    destroy() { observer.disconnect(); host.removeEventListener("scroll", onScroll, true); },
  };
}
