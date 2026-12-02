import { useEffect, useRef } from "react";

// Calls `fn` now and then every `ms` milliseconds while `enabled` is true.
// Pauses while the browser tab is hidden.
export default function usePoll(fn, ms, enabled = true, deps = []) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    const tick = () => { if (!stopped && !document.hidden) saved.current(); };
    tick();
    const id = setInterval(tick, ms);
    return () => { stopped = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, enabled, ...deps]);
}
