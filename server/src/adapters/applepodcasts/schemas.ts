/**
 * Apple Podcasts' podcast page: the data its own script reads, held as JSON in one `<script>`. Only the
 * shelf of podcasts its listeners also follow is read, and of each podcast only its id. The page is no
 * public API, so a page without that shelf is no podcasts, and one without the data at all is refused.
 */
import { z } from 'zod';

const DATA = /<script[^>]*\bid="?serialized-server-data"?[^>]*>(.*?)<\/script>/s;
/** The shelf's title on the storefront asked for. */
export const ALSO_LIKE = 'You Might Also Like';

const pageSchema = z.object({
  data: z.array(
    z.object({
      data: z.object({
        shelves: z.array(
          z.object({ title: z.string().nullish(), items: z.array(z.unknown()).nullish() }),
        ),
      }),
    }),
  ),
});
const lockupSchema = z.object({ adamId: z.string().regex(/^\d{1,20}$/) });

/** The ids of the podcasts a page's listeners also like, in Apple's order. */
export const alsoLikeSchema = z
  .string()
  .transform((html, ctx): unknown => {
    try {
      return JSON.parse(DATA.exec(html)?.[1] ?? '');
    } catch {
      ctx.addIssue({ code: 'custom', message: 'the page holds no data' });
      return z.NEVER;
    }
  })
  .pipe(pageSchema)
  .transform(({ data }) => {
    const shelves = data.flatMap((page) => page.data.shelves);
    const items = shelves.find(({ title }) => title === ALSO_LIKE)?.items ?? [];
    return items.flatMap((item) => {
      const lockup = lockupSchema.safeParse(item);
      return lockup.success ? [lockup.data.adamId] : [];
    });
  });
