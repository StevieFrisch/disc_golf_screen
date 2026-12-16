/*
 * Album covers for the board (PHONE-FEATURES.md, "Album cover"; owner's layout A).
 *
 * From Spotify's list of cover sizes the server takes the smallest that is at least ART_SIZE
 * pixels, downloads it (only from Spotify's image host), decodes the JPEG (vendor/jpeg-decoder.js),
 * shrinks it to ART_SIZE x ART_SIZE by averaging (a cover that is not square is fitted inside,
 * never cropped), cuts every color to the panel's 5 bits, and if more than MAX_COLORS colors are
 * left, merges them (median cut) so the board's 256-color palette still has room for the text.
 * Every step is plain arithmetic, so the same cover always gives the same pixels: the board and
 * the phone's mirror draw exactly the same thing.
 *
 * Result: { size, palette: [[r, g, b], ...], pixels: base64 of one palette index per pixel, row by row }.
 */
import decodeJpeg from "./vendor/jpeg-decoder.js";

export const ART_SIZE = 48;
export const MAX_COLORS = 200;
const MAX_BYTES = 400 * 1024;  // a cover bigger than this is not downloaded
const IMAGE_HOST = /^https:\/\/i\.scdn\.co\/image\/[A-Za-z0-9]{1,100}$/;

/* The cover to download: the smallest at least `size` pixels wide and high, else the biggest. */
export function pickImage(images, size = ART_SIZE) {
  const list = (Array.isArray(images) ? images : [])
    .filter((im) => im && typeof im.url === "string" && IMAGE_HOST.test(im.url))
    .map((im) => ({ url: im.url, w: Number(im.width) || 0, h: Number(im.height) || 0 }));
  if (!list.length) return null;
  const big = list.filter((im) => Math.min(im.w, im.h) >= size).sort((a, b) => a.w * a.h - b.w * b.h);
  if (big.length) return big[0].url;
  return list.sort((a, b) => b.w * b.h - a.w * a.h)[0].url;
}

export function isImageUrl(url) {
  return typeof url === "string" && IMAGE_HOST.test(url);
}

/* A short id for a cover address (the board downloads a cover only when this changes). */
export async function coverId(url) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cover\n" + url)));
  return Array.from(hash.slice(0, 6), (x) => x.toString(16).padStart(2, "0")).join("");
}

/* rgb: Uint8Array of w * h * 3. Returns size * size * 3, the picture fitted inside and centered. */
export function shrink(rgb, w, h, size = ART_SIZE) {
  const out = new Uint8Array(size * size * 3);
  const scale = Math.max(w, h) / size;                     // fit inside: the longer side fills
  const outW = Math.max(1, Math.round(w / scale)), outH = Math.max(1, Math.round(h / scale));
  const offX = Math.floor((size - outW) / 2), offY = Math.floor((size - outH) / 2);
  for (let y = 0; y < outH; y++) {
    const sy0 = Math.floor(y * h / outH), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * h / outH));
    for (let x = 0; x < outW; x++) {
      const sx0 = Math.floor(x * w / outW), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * w / outW));
      let r = 0, g = 0, b = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (sy * w + sx) * 3;
          r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; n++;
        }
      }
      const o = ((y + offY) * size + (x + offX)) * 3;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

/* A channel cut to the panel's 5 bits and back to 0..255 (what the LEDs can show). */
export function cut5(v) {
  return Math.round(Math.round(v * 31 / 255) * 255 / 31);
}

/*
 * pixels (n * 3) -> { palette, index }: at most maxColors colors. Colors are counted, then boxes of
 * colors are split at the median of their widest channel until there are maxColors boxes; each box
 * becomes the (5-bit cut) average of its pixels. Ties are broken by fixed rules: same input, same output.
 */
export function quantize(pixels, maxColors = MAX_COLORS) {
  const n = pixels.length / 3;
  const counts = new Map();
  for (let i = 0; i < n; i++) {
    const key = (pixels[i * 3] << 16) | (pixels[i * 3 + 1] << 8) | pixels[i * 3 + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const keys = Array.from(counts.keys()).sort((a, b) => a - b);
  let palette, colorOf;
  if (keys.length <= maxColors) {
    palette = keys.map((k) => [(k >> 16) & 255, (k >> 8) & 255, k & 255]);
    colorOf = new Map(keys.map((k, i) => [k, i]));
  } else {
    const ch = (k, c) => (k >> (16 - 8 * c)) & 255;
    const range = (box) => {
      let best = -1, at = 0;
      for (let c = 0; c < 3; c++) {
        let lo = 255, hi = 0;
        for (const k of box) { const v = ch(k, c); if (v < lo) lo = v; if (v > hi) hi = v; }
        if (hi - lo > best) { best = hi - lo; at = c; }
      }
      return [best, at];
    };
    let boxes = [keys];
    while (boxes.length < maxColors) {
      let pick = -1, pickRange = 0, pickCh = 0;
      boxes.forEach((box, i) => {
        if (box.length < 2) return;
        const [r, c] = range(box);
        if (r > pickRange) { pick = i; pickRange = r; pickCh = c; }
      });
      if (pick < 0) break;
      const box = boxes[pick].slice().sort((a, b) => (ch(a, pickCh) - ch(b, pickCh)) || (a - b));
      let total = 0;
      for (const k of box) total += counts.get(k);
      let half = 0, cutAt = 1;
      for (let i = 0; i < box.length - 1; i++) {
        half += counts.get(box[i]);
        cutAt = i + 1;
        if (half * 2 >= total) break;
      }
      boxes.splice(pick, 1, box.slice(0, cutAt), box.slice(cutAt));
    }
    colorOf = new Map();
    palette = boxes.map((box, i) => {
      let r = 0, g = 0, b = 0, w = 0;
      for (const k of box) {
        const c = counts.get(k);
        r += ((k >> 16) & 255) * c; g += ((k >> 8) & 255) * c; b += (k & 255) * c; w += c;
        colorOf.set(k, i);
      }
      return [cut5(r / w), cut5(g / w), cut5(b / w)];
    });
  }
  const index = new Uint8Array(n);
  for (let i = 0; i < n; i++) index[i] = colorOf.get((pixels[i * 3] << 16) | (pixels[i * 3 + 1] << 8) | pixels[i * 3 + 2]);
  return { palette, index };
}

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

/* JPEG bytes -> the board's cover. Throws on a picture it cannot read. */
export function makeArt(jpegBytes, size = ART_SIZE) {
  const img = decodeJpeg(jpegBytes, { useTArray: true, formatAsRGBA: false, maxResolutionInMP: 2, maxMemoryUsageInMB: 32 });
  if (!img.width || !img.height) throw new Error("empty picture");
  const small = shrink(img.data, img.width, img.height, size);
  for (let i = 0; i < small.length; i++) small[i] = cut5(small[i]);
  const { palette, index } = quantize(small, MAX_COLORS);
  return { size, palette, pixels: base64(index) };
}

/* Download a cover from Spotify's image host and make the board's version of it.
   imageBase (local testing only): fetch the same path from a fake image host instead. */
export async function fetchArt(url, size = ART_SIZE, imageBase = null) {
  if (!isImageUrl(url)) throw new Error("not a Spotify cover address");
  const res = await fetch(imageBase ? imageBase + new URL(url).pathname : url, { headers: { accept: "image/jpeg" } });
  if (!res.ok) throw new Error("cover download returned HTTP " + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("cover too big");
  return makeArt(bytes, size);
}
