import { useEffect, type RefObject } from "react";

const AT_END = 48;

/**
 * Keeps both ends of a chat in view while the composer below it grows: the last
 * message, if it was in view before, and the line being typed. WebKit does
 * neither by itself, and no browser knows of the bar over the end of the page
 * on small screens (the form's `scroll-margin-bottom`).
 */
export function useRoomForComposer(
  listRef: RefObject<HTMLElement | null>,
  composerRef: RefObject<HTMLTextAreaElement | null>,
): void {
  useEffect(() => {
    const list = listRef.current;
    const composer = composerRef.current;
    const form = composer?.form;
    if (!list || !composer || !form) return;
    let listHeight = list.clientHeight;
    let formHeight = form.offsetHeight;
    const observer = new ResizeObserver(() => {
      const lost = listHeight - list.clientHeight;
      const hasGrown = formHeight > 0 && form.offsetHeight > formHeight;
      listHeight = list.clientHeight;
      formHeight = form.offsetHeight;
      const below = list.scrollHeight - list.scrollTop - list.clientHeight;
      if (lost > 0 && below > 0 && below - lost <= AT_END) list.scrollTop = list.scrollHeight;
      if (hasGrown && document.activeElement === composer) form.scrollIntoView({ block: "nearest" });
    });
    observer.observe(list);
    observer.observe(form);
    return () => observer.disconnect();
  }, [listRef, composerRef]);
}
