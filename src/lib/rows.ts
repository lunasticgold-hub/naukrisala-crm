/** The database hands out at most 1,000 rows at a time. This asks again until everything is here (or `max`), so lists and totals are complete.
 *  The query must have a fixed order that ends with a unique column. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>, max = 20_000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw new Error('Could not load everything. Please reload the page.')
    out.push(...((data ?? []) as T[])); if ((data?.length ?? 0) < 1000) break
  }
  return out
}
/** One spreadsheet cell. Names and notes come from outside (website forms), so text that a spreadsheet would run as a formula is made plain. */
export const csvCell = (x: unknown) => { const v = String(x ?? ''); return `"${(/^[=+\-@\t\r]/.test(v) && !/^\+?[\d ]+$|^-?\d+(\.\d+)?$/.test(v) ? "'" + v : v).replace(/"/g, '""')}"` }
