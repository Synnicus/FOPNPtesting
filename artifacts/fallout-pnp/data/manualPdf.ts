export const MANUAL_PDF_PUBLIC_PATH = '/manual/fallout-pnp-2.0.pdf';
export const MANUAL_PRINTED_PAGE_COUNT = 156;
export const MANUAL_PDF_PAGE_OFFSET = 1;

export function resolveManualPrintedPage(reference: string, preferredPage?: number): number {
  const citedPage = reference.match(/\bp{1,2}\.\s*(\d+)/i)?.[1];
  const page = preferredPage ?? (citedPage ? Number(citedPage) : Number.NaN);
  if (!Number.isInteger(page) || page < 1 || page > MANUAL_PRINTED_PAGE_COUNT) {
    throw new RangeError(`Invalid Fallout PnP manual page: ${String(page)}`);
  }
  return page;
}

export function manualPdfPageFromPrintedPage(printedPage: number): number {
  const page = resolveManualPrintedPage(`p. ${printedPage}`);
  return page + MANUAL_PDF_PAGE_OFFSET;
}

export function manualPdfUrl(printedPage: number, origin: string): string {
  const pdfPage = manualPdfPageFromPrintedPage(printedPage);
  return new URL(`${MANUAL_PDF_PUBLIC_PATH}#page=${pdfPage}`, origin).toString();
}
