import type { PlaceRecord } from "../../src/types";

export const placeLabels: Record<keyof PlaceRecord, string> = {
  place_id: "ID tempat", name: "Nama", website: "Situs web", phone: "Telepon", rating: "Rating bintang", review_count: "Total ulasan", address: "Alamat",
  city: "Kota", state: "Wilayah", country: "Negara", maps_url: "URL Google Maps", category: "Kategori",
  email: "Email utama", emails: "Daftar email", tile_id: "ID area", scraped_at: "Waktu scraping", enriched_at: "Waktu pengayaan",
};
