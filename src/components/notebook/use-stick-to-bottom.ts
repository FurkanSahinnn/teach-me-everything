import { useCallback, useEffect, useRef } from "react";

/** Follows new content only while the reader is already at the end of it. */
export function useStickToBottom(content: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const list = ref.current;
    if (list && following.current) list.scrollTop = list.scrollHeight;
  }, [content]);
  const onScroll = useCallback(() => {
    const list = ref.current;
    if (list) following.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 48;
  }, []);
  const follow = useCallback(() => {
    following.current = true;
  }, []);
  return { ref, onScroll, follow };
}
