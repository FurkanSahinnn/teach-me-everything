import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A callback whose identity never changes and which always runs the latest
 * closure. Memoized chat bubbles ignore callback identity, so without this an
 * old bubble would act on the state it was first rendered with.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
