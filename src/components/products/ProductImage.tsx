import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { resolveImage, isStoredImage } from "@/services/imageService";
import { cn } from "@/lib/utils";

/** Renders a product image (URL or stored photo) with a graceful dark-studio fallback. */
export function ProductImage({
  src,
  alt,
  className,
  eager,
}: {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(isStoredImage(src) ? null : src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src) return setFailed(true);
    if (!isStoredImage(src)) return setUrl(src);
    setUrl(null);
    let alive = true;
    resolveImage(src).then((u) => {
      if (!alive) return;
      if (u) setUrl(u);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [src]);

  if (failed || !url) {
    return (
      <div
        className={cn(
          "flex items-center justify-center bg-gradient-to-br from-secondary via-muted to-background text-muted-foreground",
          className,
        )}
        role="img"
        aria-label={alt}
      >
        {failed ? (
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border/60 bg-card/60">
            <Package className="h-5 w-5 text-muted-foreground/80" />
          </div>
        ) : (
          <div className="h-full w-full animate-pulse bg-muted" />
        )}
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("bg-muted object-cover", className)}
    />
  );
}
