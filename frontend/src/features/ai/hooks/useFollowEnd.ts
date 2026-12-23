import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Closer than this to the end counts as being there. */
const END_DISTANCE = 48;

/**
 * Keeps the end of a growing list in view until the user scrolls up, and again once they are back
 * at the end. It watches the rendered size, because math and deferred text get their height later
 * than the state changes.
 */
export function useFollowEnd(scrollerRef: RefObject<HTMLElement | null>, itemCount: number) {
  const listRef = useRef<HTMLOListElement>(null);
  const isFollowing = useRef(true);
  const lastTop = useRef(0);

  useLayoutEffect(() => {
    // A new question always scrolls into view, also when the user was reading further up.
    isFollowing.current = true;
  }, [itemCount]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const list = listRef.current;
    if (!scroller || !list) return;
    const observer = new ResizeObserver(() => {
      if (isFollowing.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(list);
    // The scroller shrinks when the on-screen keyboard opens or changes are waiting below it.
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollerRef]);

  const handleScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const isAtEnd = scrollHeight - scrollTop - clientHeight < END_DISTANCE;
    // Growing content also moves the end away, so only going up means that the user left it.
    if (isAtEnd) isFollowing.current = true;
    else if (scrollTop < lastTop.current) isFollowing.current = false;
    lastTop.current = scrollTop;
  };

  return { listRef, handleScroll };
}
