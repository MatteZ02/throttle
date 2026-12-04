// Two throttles side by side from this window width (dp) up, and only in
// landscape (brief §6.6; decided by the user). Phones stay single: the widest
// phones are about 930 dp in landscape.
export const SPLIT_MIN_WIDTH = 960;

export const throttleCount = (
  windowWidth: number,
  windowHeight: number,
): 1 | 2 =>
  windowWidth >= SPLIT_MIN_WIDTH && windowWidth > windowHeight ? 2 : 1;

// The photo in the loco and consist editors: full width on phones in
// portrait, but at most this wide (dp), and at most EDITOR_PHOTO_HEIGHT_SHARE
// of the window height tall, so it stays a preview on tablets and in
// landscape. Photos are 16:9.
export const EDITOR_PHOTO_MAX_WIDTH = 400;
const EDITOR_PHOTO_HEIGHT_SHARE = 0.3;

export const editorPhotoMaxWidth = (windowHeight: number): number =>
  Math.min(
    EDITOR_PHOTO_MAX_WIDTH,
    Math.round((windowHeight * EDITOR_PHOTO_HEIGHT_SHARE * 16) / 9),
  );

// Function buttons grow with the space up to this height (dp), so they do
// not become tall slabs on tablets in portrait.
export const MAX_FUNCTION_ROW_HEIGHT = 96;

// How many function pages fit stacked in the given height. Taller screens
// show more pages at once (decided by the user); at least one.
export const functionPagesPerView = (
  height: number,
  rowsPerPage: number,
  rowGap: number,
  pageCount: number,
): number => {
  const pageHeight =
    rowsPerPage * MAX_FUNCTION_ROW_HEIGHT + (rowsPerPage - 1) * rowGap;
  const fitting = Math.floor((height + rowGap) / (pageHeight + rowGap));
  return Math.max(1, Math.min(pageCount, fitting));
};
