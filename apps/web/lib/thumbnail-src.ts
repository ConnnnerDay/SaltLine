/** A photo for a small thumbnail: iNaturalist's 240px "small" size, not
 * the 500px "medium" (up to ~300KB) the full-size frames use.
 * Self-hosted photos are already small. */
export function thumbnailSrc(src: string): string {
  return src.includes('inaturalist-open-data') ? src.replace('/medium.', '/small.') : src
}
