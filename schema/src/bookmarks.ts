/**
 * Bookmarks: named places in an item, kept on the item's own server as the person. Only
 * Audiobookshelf keeps them, per library item, told apart by their time; Jellyfin keeps none, so
 * a Jellyfin ref is refused. A podcast episode's bookmark sits on its podcast, as ABS keeps it. On a
 * book the person's own account does not reach, Auralis keeps it until that account does.
 */
import { MediaRef, MediaRefKey } from './play.js';
import { z } from './zod.js';

/** A named place in an item. A podcast episode's is kept on its podcast. */
export const Bookmark = z
  .object({
    ref: MediaRef,
    /**
     * Where in the item, in seconds from its start. It tells an item's bookmarks apart. Those made here are at
     * whole seconds; one made by another client of Audiobookshelf may not be.
     */
    time: z.number().nonnegative(),
    title: z.string(),
    /** When it was made, in milliseconds since the epoch. */
    createdAt: z.number().int(),
  })
  .openapi('Bookmark');
export type Bookmark = z.infer<typeof Bookmark>;

/** An item's bookmarks, in the order they sit in it. */
export const BookmarkList = z
  .object({
    /** In the order of their `time`. */
    bookmarks: z.array(Bookmark),
  })
  .openapi('BookmarkList');
export type BookmarkList = z.infer<typeof BookmarkList>;

/** Whose bookmarks to list. */
export const BookmarksQuery = z.object({ ref: MediaRefKey });
export type BookmarksQuery = z.infer<typeof BookmarksQuery>;

/** A bookmark to make. */
export const CreateBookmarkBody = z
  .object({
    ref: MediaRef,
    /** Where in the item, in whole seconds from its start. */
    time: z.number().int().nonnegative(),
    /** 1 to 200 characters, without the spaces around them. */
    title: z.string().trim().min(1).max(200),
  })
  .openapi('CreateBookmarkBody');
export type CreateBookmarkBody = z.infer<typeof CreateBookmarkBody>;

/** One bookmark, by its item and its time. */
export const BookmarkParams = z.object({
  ref: MediaRefKey,
  /** The bookmark's `time` as the list gave it, such as `12` or `12.5`. */
  time: z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,9})?$/),
});
export type BookmarkParams = z.infer<typeof BookmarkParams>;
