import type { CountryConfig } from "../types.js";

const cities = [
  { code: "JKT", name: "Jakarta", lat: -6.2088, lng: 106.8456 },
  { code: "BDG", name: "Bandung", lat: -6.9175, lng: 107.6191 },
  { code: "SMG", name: "Semarang", lat: -6.9667, lng: 110.4167 },
  { code: "YGY", name: "Yogyakarta", lat: -7.7956, lng: 110.3695 },
  { code: "SBY", name: "Surabaya", lat: -7.2575, lng: 112.7521 },
  { code: "DPS", name: "Denpasar", lat: -8.6705, lng: 115.2126 },
  { code: "MDN", name: "Medan", lat: 3.5952, lng: 98.6722 },
  { code: "MKS", name: "Makassar", lat: -5.1477, lng: 119.4327 },
];

export const idCountry: CountryConfig = {
  country: "id",
  countryName: "Indonesia",
  tiles: cities.map((city) => ({
    ...city,
    id: city.code,
    queryLocation: `${city.name}, Indonesia`,
    zoom: 12,
  })),
};
