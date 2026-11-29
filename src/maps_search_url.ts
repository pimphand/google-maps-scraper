/** Return a Google Maps search link without share tracking or fragments. */
export function parseMapsSearchUrl(input: unknown): { url: string; query: string } {
  const message = "Masukkan tautan pencarian Google Maps, misalnya https://www.google.com/maps/search/sekolah/.";
  if (typeof input !== "string") throw new Error(message);
  try {
    const url = new URL(input.trim());
    if (url.origin !== "https://www.google.com" && url.origin !== "https://google.com") {
      throw new Error(message);
    }
    const path = url.pathname.match(/^\/maps\/search\/([^/]+)(?:\/@-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,\d+(?:\.\d+)?z)?(?:\/data=[^/]+)?\/?$/);
    if (!path || url.username || url.password) throw new Error(message);
    const query = decodeURIComponent(path[1].replace(/\+/g, " ")).trim();
    if (!query || query.startsWith("@") || query.startsWith("data=") || /[\x00-\x1f\x7f]/.test(query)) {
      throw new Error(message);
    }
    return { url: `https://www.google.com${url.pathname.replace(/\/$/, "")}`, query };
  } catch {
    throw new Error(message);
  }
}
