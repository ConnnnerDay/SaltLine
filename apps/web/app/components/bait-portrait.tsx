import { FishingHook, Slice } from 'lucide-react'
import type { BaitArtId } from '@/lib/bait-info'
import baitPhotos from '@/lib/bait-photos.json'
import { cx } from './ui/cx'

export type BaitPhoto = {
  src: string
  width: number
  height: number
  species: string
  credit: string
  license: string
  license_url: string
  source_url: string
}

/** A photo of each bait, by the bait's kind and, where one bait has its
 * own fish, by the way of catching it (apps/api's
 * scripts/fetch_bait_photos.py: Creative Commons photos from
 * iNaturalist, served by the site). */
export const BAIT_PHOTOS = baitPhotos as Record<string, BaitPhoto>

export function baitPhotoFor(art: BaitArtId | undefined, method?: string): BaitPhoto | null {
  return (method && BAIT_PHOTOS[method]) || (art && BAIT_PHOTOS[art]) || null
}

/**
 * A small photo of the bait itself (the Bait this month cards, a folded
 * bait card). Cut bait and lures aren't one animal, so they get a plain
 * pictogram. Decorative: the bait's name is always beside it, and the
 * photographer is credited where the photo is shown large and in the
 * Bait page's photo credits.
 */
export function BaitPortrait({
  art,
  method,
  className = 'h-16 w-24',
}: {
  art: BaitArtId
  method?: string
  className?: string
}) {
  const photo = baitPhotoFor(art, method)
  if (!photo) {
    const Icon = art === 'lure' ? FishingHook : Slice
    return (
      <span
        aria-hidden="true"
        className={cx('flex shrink-0 items-center justify-center rounded-md border border-border bg-bg text-primary', className)}
      >
        <Icon className="size-6" />
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photo.src}
      alt=""
      loading="lazy"
      width={photo.width}
      height={photo.height}
      title={`Photo: ${photo.credit}, ${photo.license}`}
      className={cx('shrink-0 rounded-md border border-border bg-bg object-cover', className)}
    />
  )
}

/** The bait's photo shown large, with the credit its license asks for. */
export function BaitPhotoFigure({
  art,
  method,
  name,
  className,
}: {
  art: BaitArtId | undefined
  method?: string
  name: string
  className?: string
}) {
  const photo = baitPhotoFor(art, method)
  if (!photo) return null
  return (
    <figure className={cx('group relative overflow-hidden rounded-md border border-border bg-bg', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.src}
        alt={name}
        loading="lazy"
        width={photo.width}
        height={photo.height}
        className="aspect-[16/9] h-auto w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
      />
      <figcaption className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-1.5 pt-5 text-right text-[0.6875rem] text-white/85">
        <a href={photo.source_url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
          Photo: {photo.credit} · {photo.license}
        </a>
      </figcaption>
    </figure>
  )
}
