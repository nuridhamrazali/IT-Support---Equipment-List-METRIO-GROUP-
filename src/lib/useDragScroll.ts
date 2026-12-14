import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, label, [role="button"]';

export function useHorizontalDragScroll() {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragState = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false,
  });

  const suppressClickRef = useRef(false);

  useEffect(() => {
    const handleWindowMouseMove = (e: MouseEvent) => {
      const state = dragState.current;
      const el = scrollRef.current;
      if (!state.active || !el) return;

      const dx = e.clientX - state.startX;
      if (!state.didDrag && Math.abs(dx) > 5) {
        state.didDrag = true;
        setIsDragging(true);
      }

      if (state.didDrag) {
        el.scrollLeft = state.startScrollLeft - dx;
      }
    };

    const handleWindowMouseUp = () => {
      const state = dragState.current;
      if (!state.active) return;

      if (state.didDrag) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      state.active = false;
      state.didDrag = false;
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, []);

  const onMouseDown = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(INTERACTIVE_SELECTOR)) {
      return;
    }

    const el = scrollRef.current;
    if (!el) return;

    dragState.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    };
  }, []);

  const onClickCapture = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  }, []);

  return {
    scrollRef,
    isDragging,
    dragHandlers: {
      onMouseDown,
      onClickCapture,
    },
  };
}
