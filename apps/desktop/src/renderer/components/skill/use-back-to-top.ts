import { useCallback, useRef, useState, type RefObject } from "react";

export const BACK_TO_TOP_THRESHOLD_PX = 480;

/**
 * "Back to top" visibility driven by the detail content scroll position.
 *
 * The scroll handler must stay allocation-free and must not call setState on
 * every scroll event: SkillFullDetailPage is a large component, and re-running
 * its render body on every frame (even for a same-value setState that React
 * bails out late) is measurable scroll jank. The ref guard makes scrolling a
 * pure read except for the single frame where the threshold is crossed.
 * 滚动路径上零 setState：只有越过阈值的第一次触发更新，其余滚动事件只做
 * 一次布尔比较，避免大组件在每帧重跑渲染函数体。
 */
export function useBackToTopVisibility(
  contentScrollRef: RefObject<HTMLElement | null>,
): {
  showBackToTop: boolean;
  handleContentScroll: () => void;
  scrollToTop: () => void;
} {
  const [showBackToTop, setShowBackToTop] = useState(false);
  const visibleRef = useRef(false);

  const handleContentScroll = useCallback(() => {
    const scrollTop = contentScrollRef.current?.scrollTop ?? 0;
    const next = scrollTop > BACK_TO_TOP_THRESHOLD_PX;
    if (next === visibleRef.current) return;
    visibleRef.current = next;
    setShowBackToTop(next);
  }, [contentScrollRef]);

  const scrollToTop = useCallback(() => {
    contentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [contentScrollRef]);

  return { showBackToTop, handleContentScroll, scrollToTop };
}
