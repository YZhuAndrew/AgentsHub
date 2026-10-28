import { useEffect, useState } from "react";
import { ImageIcon, Loader2Icon } from "lucide-react";

/** Fetches a data URL for a markdown image reference, or null when the
 *  reference cannot be resolved inside the skill repo. */
export type LocalMarkdownImageResolver = (
  src: string,
) => Promise<string | null>;

interface LocalMarkdownImageProps {
  /** Raw relative image src taken from the markdown source. */
  src: string;
  alt: string;
  resolver: LocalMarkdownImageResolver;
}

type LocalMarkdownImageLoadState =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "loaded"; dataUrl: string };

/**
 * Renders a markdown-referenced local skill image by resolving it to a data
 * URL through the injected resolver. Shows a quiet placeholder while loading
 * and an alt-text fallback when the image cannot be resolved or exceeds the
 * main-process preview size limit.
 */
export function LocalMarkdownImage({
  src,
  alt,
  resolver,
}: LocalMarkdownImageProps) {
  const [state, setState] = useState<LocalMarkdownImageLoadState>({
    phase: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    setState({ phase: "loading" });
    resolver(src).then(
      (dataUrl) => {
        if (cancelled) {
          return;
        }
        setState(
          dataUrl ? { phase: "loaded", dataUrl } : { phase: "failed" },
        );
      },
      () => {
        if (cancelled) {
          return;
        }
        setState({ phase: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [src, resolver]);

  if (state.phase === "loaded") {
    return <img src={state.dataUrl} alt={alt} loading="lazy" />;
  }

  if (state.phase === "loading") {
    return (
      <span
        data-testid="skill-markdown-image-loading"
        aria-hidden="true"
        className="inline-flex h-20 w-32 items-center justify-center rounded-md bg-muted/30 align-middle text-muted-foreground/30"
      >
        <Loader2Icon className="h-5 w-5 animate-spin opacity-50" />
      </span>
    );
  }

  return (
    <span
      data-testid="skill-markdown-image-fallback"
      className="inline-flex max-w-full items-center gap-2 rounded-md bg-muted/30 px-3 py-2 align-middle text-xs text-muted-foreground"
    >
      <ImageIcon aria-hidden="true" className="h-4 w-4 shrink-0 opacity-50" />
      <span className="break-all">{alt}</span>
    </span>
  );
}
