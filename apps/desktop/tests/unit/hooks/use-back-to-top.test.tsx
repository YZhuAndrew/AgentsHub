import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  BACK_TO_TOP_THRESHOLD_PX,
  useBackToTopVisibility,
} from "../../../src/renderer/components/skill/use-back-to-top";

function createScrollElement() {
  const element = document.createElement("div");
  Object.defineProperty(element, "scrollTop", {
    writable: true,
    value: 0,
  });
  return element;
}



describe("useBackToTopVisibility", () => {
  it("flips visible only when crossing the threshold", () => {
    const element = createScrollElement();
    const ref = createRef<HTMLElement>();
    // renderHook requires the ref object to point at our element.
    (ref as { current: HTMLElement | null }).current = element;

    const { result } = renderHook(() => useBackToTopVisibility(ref));
    expect(result.current.showBackToTop).toBe(false);

    act(() => {
      element.scrollTop = BACK_TO_TOP_THRESHOLD_PX - 1;
      result.current.handleContentScroll();
    });
    expect(result.current.showBackToTop).toBe(false);

    act(() => {
      element.scrollTop = BACK_TO_TOP_THRESHOLD_PX + 1;
      result.current.handleContentScroll();
    });
    expect(result.current.showBackToTop).toBe(true);

    act(() => {
      element.scrollTop = BACK_TO_TOP_THRESHOLD_PX + 400;
      result.current.handleContentScroll();
    });
    expect(result.current.showBackToTop).toBe(true);

    act(() => {
      element.scrollTop = 0;
      result.current.handleContentScroll();
    });
    expect(result.current.showBackToTop).toBe(false);
  });

  it("does not re-render on scroll events that keep the same visibility", () => {
    const element = createScrollElement();
    const ref = createRef<HTMLElement>();
    (ref as { current: HTMLElement | null }).current = element;

    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount += 1;
      return useBackToTopVisibility(ref);
    });

    act(() => {
      for (const offset of [10, 60, 120, 240, 360, 480]) {
        element.scrollTop = offset;
        result.current.handleContentScroll();
      }
    });

    expect(result.current.showBackToTop).toBe(false);
    const rendersBeforeThreshold = renderCount;
    expect(rendersBeforeThreshold).toBe(1);

    act(() => {
      for (const offset of [481, 500, 800, 1200, 2000]) {
        element.scrollTop = offset;
        result.current.handleContentScroll();
      }
    });

    expect(result.current.showBackToTop).toBe(true);
    // One extra render for the single threshold flip; the remaining scroll
    // events must not schedule renders.
    expect(renderCount).toBe(rendersBeforeThreshold + 1);
  });

  it("scrollToTop smooth-scrolls the bound element", () => {
    const element = createScrollElement();
    const ref = createRef<HTMLElement>();
    (ref as { current: HTMLElement | null }).current = element;
    vi.spyOn(element, "scrollTo").mockImplementation(() => undefined);

    const { result } = renderHook(() => useBackToTopVisibility(ref));
    act(() => {
      result.current.scrollToTop();
    });

    expect(element.scrollTo).toHaveBeenCalledWith({
      top: 0,
      behavior: "smooth",
    });
  });
});
