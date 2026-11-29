const provinces = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Jambi", "Sumatera Selatan",
  "Bengkulu", "Lampung", "Kepulauan Bangka Belitung", "Kepulauan Riau", "DKI Jakarta",
  "Jawa Barat", "Jawa Tengah", "Daerah Istimewa Yogyakarta", "Jawa Timur", "Banten",
  "Bali", "Nusa Tenggara Barat", "Nusa Tenggara Timur", "Kalimantan Barat",
  "Kalimantan Tengah", "Kalimantan Selatan", "Kalimantan Timur", "Kalimantan Utara",
  "Sulawesi Utara", "Sulawesi Tengah", "Sulawesi Selatan", "Sulawesi Tenggara",
  "Gorontalo", "Sulawesi Barat", "Maluku", "Maluku Utara", "Papua Barat",
  "Papua Barat Daya", "Papua", "Papua Selatan", "Papua Tengah", "Papua Pegunungan",
];
const localNames = new Map(provinces.map((name) => [name.toLowerCase(), name]));
for (const [alias, name] of Object.entries({
  "central java": "Jawa Tengah", "east java": "Jawa Timur", "west java": "Jawa Barat",
  "special region of yogyakarta": "Daerah Istimewa Yogyakarta", "di yogyakarta": "Daerah Istimewa Yogyakarta",
  "jakarta": "DKI Jakarta", "special capital region of jakarta": "DKI Jakarta",
  "north sumatra": "Sumatera Utara", "west sumatra": "Sumatera Barat", "south sumatra": "Sumatera Selatan",
  "west kalimantan": "Kalimantan Barat", "east kalimantan": "Kalimantan Timur",
  "south sulawesi": "Sulawesi Selatan", "north sulawesi": "Sulawesi Utara",
})) localNames.set(alias, name);

const emirates = new Map(
  ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Ras Al Khaimah", "Fujairah", "Umm Al Quwain"]
    .map((name) => [name.toLowerCase(), name]),
);

function lastIndex(parts: string[], matches: (value: string) => boolean) {
  const index = [...parts].reverse().findIndex(matches);
  return index < 0 ? -1 : parts.length - 1 - index;
}

export function placeLocation(address: string | null, countryHint = "") {
  const parts = (address ?? "").split(/,|\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  const last = parts.at(-1)?.toLowerCase();
  const hint = countryHint.toUpperCase();
  const explicitCountry = last === "indonesia" ? "ID"
    : ["united arab emirates", "uae", "uni emirat arab"].includes(last ?? "") ? "AE"
    : ["united states", "united states of america", "usa", "amerika serikat"].includes(last ?? "") ? "US"
    : "";
  const provincePart = (part: string) => part.replace(/\s+\d{5}$/, "").replace(/^provinsi\s+/i, "").toLowerCase();
  const provinceIndex = lastIndex(parts, (part) => localNames.has(provincePart(part)));
  const subregion = lastIndex(parts, (part) => /^(?:kota|kab\.?|kabupaten)\s+\p{L}/iu.test(part));
  const indonesiaAddress = provinceIndex >= 0 && (subregion >= 0 || /\d{5}$/.test(parts[provinceIndex]));
  const country = explicitCountry || (indonesiaAddress ? "ID" : hint === "XX" ? "" : hint);

  if (country === "ID") {
    const state = localNames.get(provincePart(parts[provinceIndex] ?? "")) ?? null;
    const city = subregion >= 0 ? parts[subregion] : (provinceIndex >= 2 ? parts[provinceIndex - 1] : null);
    return { country: "ID", state, city };
  }

  if (country === "AE") {
    const state = [...parts].reverse().map((part) => emirates.get(part.toLowerCase())).find(Boolean) ?? null;
    return { country: "AE", state, city: state };
  }

  if (country === "US") {
    const stateIndex = lastIndex(parts, (part) => /^[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$/.test(part) && part !== "US");
    const state = stateIndex >= 0 ? parts[stateIndex].slice(0, 2) : null;
    return { country: "US", state, city: stateIndex >= 1 ? parts[stateIndex - 1] : null };
  }

  return { country, state: null, city: null };
}
