import { AnchorHTMLAttributes, ImgHTMLAttributes } from "react";
import { useStorageUrl } from "@/hooks/useStorageUrl";

/** An image from a post (its text or its processed photos); see useStorageUrl. */
export const StorageImage = ({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) => {
  const { url, isStorage, retry } = useStorageUrl(typeof src === "string" ? src : undefined);
  if (!isStorage) return <img src={src} {...props} />;
  // Nothing until the lookup answers, rather than a link that may have been revoked.
  if (!url) return null;
  return (
    <img
      src={url}
      {...props}
      onError={(e) => {
        retry();
        props.onError?.(e);
      }}
    />
  );
};

/**
 * A link in a post. One to the log's own image (a photo linked rather than shown) gets
 * the current link the same way; until it arrives, the saved one. Other links are as
 * they were.
 */
export const StorageLink = ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => {
  const { url } = useStorageUrl(href);
  return <a href={url ?? href} {...props} />;
};

export default StorageImage;
