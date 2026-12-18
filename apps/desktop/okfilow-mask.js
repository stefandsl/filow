// OK Filow: password fields are blacked out of every screenshot before it is resized and encoded, on
// every route, so neither a model nor a saved answer ever has a visible password, PIN or one-time code.
// The rectangles come from the screen names helper (okfilow-uia.js): its own search of every window for
// password fields at any depth, and the fields its walk met. Their values are never read. Focus is never
// used: by the time the picture is taken OK Filow's own panel may have it.
// A picture that leaves the PC (the cloud, or the user's own server on another host) is held, and the
// question goes with words only, whenever it is not known to be safe: see holdReason. On this PC what is
// known is masked. A picture whose pixels cannot be blacked out is never kept on any route.
// The fail-closed rule follows freefall (MIT, SecureFieldMask.swift).

const { isPasswordRow } = require("./okfilow-uia");

/** Physical pixels added on each side of a field: an outline or a caret just outside its rectangle. */
const MARGIN_PX = 4;

/** The password rectangles of a scan, in physical pixels: the password search's and the walk's flagged rows. */
function passwordRects(scan) {
  if (!scan || typeof scan !== "object") return [];
  const out = [];
  for (const row of Array.isArray(scan.elements) ? scan.elements : []) {
    if (!isPasswordRow(row)) continue;
    const [x, y, width, height] = row.slice(2, 6).map(Number);
    if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) out.push({ x, y, width, height });
  }
  for (const r of scan.passwords?.rects || []) out.push(r);
  // a window that cannot be read (a program run as administrator): all of it
  for (const r of scan.passwords?.covered || []) out.push(r);
  return out;
}

/**
 * Why a picture that leaves the PC must be held, or "" when it may go. `privacy` is what scanForShot
 * gave ({ scan, miss }); `leaves`: the picture goes to a recipient that is not this PC. It fails closed:
 * no scan on Windows (`timeout`, `missing`, `failed`), no password search in it (`search unknown`), or a
 * window whose password search timed out or failed, the window in front included (`timeout`, `failed`).
 * The general walk running out of time holds nothing: the search has its own time. Where there is nothing
 * to ask (not Windows: `miss` null) nothing is held.
 */
function holdReason(privacy, leaves) {
  if (!leaves || !privacy) return "";
  const { scan, miss } = privacy;
  if (!scan) return miss || "";
  const p = scan.passwords;
  if (!p) return "search unknown";
  return p.held || "";
}

/**
 * The rectangles on one picture: `display` is its screen in physical pixels, `size` the picture's own
 * pixels (a thumbnail may be smaller). Each grows by the margin, rounds outwards and is clipped.
 */
function pictureRects(rects, display, size, margin = MARGIN_PX) {
  if (!display || !(display.width > 0) || !(display.height > 0) || !size || !(size.width > 0) || !(size.height > 0)) return [];
  const sx = size.width / display.width, sy = size.height / display.height;
  const out = [];
  for (const r of rects) {
    const x1 = Math.max(0, Math.floor((r.x - margin - display.x) * sx));
    const y1 = Math.max(0, Math.floor((r.y - margin - display.y) * sy));
    const x2 = Math.min(size.width, Math.ceil((r.x + r.width + margin - display.x) * sx));
    const y2 = Math.min(size.height, Math.ceil((r.y + r.height + margin - display.y) * sy));
    if (x2 > x1 && y2 > y1) out.push({ x1, y1, x2, y2 });
  }
  return out;
}

/**
 * The picture with these rectangles (its own pixels) filled black, or null when its pixels cannot be
 * read or written. Electron's nativeImage: 4 bytes a pixel, the alpha last.
 */
function fillBlack(img, rects, nativeImage) {
  if (!rects.length) return img;
  try {
    const { width, height } = img.getSize();
    const pixels = img.toBitmap();
    if (!pixels || pixels.length < width * height * 4) return null;
    const out = Buffer.from(pixels);
    for (const { x1, y1, x2, y2 } of rects) {
      for (let y = y1; y < y2; y++) {
        for (let i = (y * width + x1) * 4, end = (y * width + x2) * 4; i < end; i += 4) {
          out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 255;
        }
      }
    }
    const masked = nativeImage.createFromBitmap(out, { width, height });
    return masked && !masked.isEmpty() ? masked : null;
  } catch {
    return null;
  }
}

/**
 * One screen's picture with its password fields black. `display` is that screen in physical pixels
 * (null: nothing is known about it). Gives { img } or { img: null } when there was something to black
 * out and it could not be done.
 */
function maskPicture(img, scan, display, nativeImage) {
  const rects = pictureRects(passwordRects(scan), display, img.getSize());
  return { img: fillBlack(img, rects, nativeImage), count: rects.length };
}

/**
 * A picture to save to a file (an ink save to Pictures): masked, or { img: null, why } when any password
 * search did not end well or the pixels cannot be blacked out. A saved file can be copied anywhere later,
 * so it fails closed like a picture that leaves the PC, also on this PC.
 */
function maskForSave(img, privacy, display, nativeImage) {
  const why = holdReason(privacy, true) || (privacy?.scan && !display ? "failed" : "");
  if (why) return { img: null, count: 0, why };
  const masked = maskPicture(img, privacy?.scan ?? null, display, nativeImage);
  return { ...masked, why: masked.img ? "" : "unreadable" };
}

module.exports = { passwordRects, holdReason, pictureRects, fillBlack, maskPicture, maskForSave, MARGIN_PX };
