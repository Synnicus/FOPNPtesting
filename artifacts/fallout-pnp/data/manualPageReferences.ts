export const MANUAL_PRINTED_PAGE_COUNT = 156;

export function resolveManualPrintedPage(reference: string, preferredPage?: number): number {
  const citedPage = reference.match(/\bp{1,2}\.\s*(\d+)/i)?.[1];
  const page = preferredPage ?? (citedPage ? Number(citedPage) : Number.NaN);
  if (!Number.isInteger(page) || page < 1 || page > MANUAL_PRINTED_PAGE_COUNT) {
    throw new RangeError(`Invalid Fallout PnP manual page: ${String(page)}`);
  }
  return page;
}
