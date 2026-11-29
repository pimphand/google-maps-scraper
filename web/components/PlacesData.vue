<script setup lang="ts">
import { Search } from "@lucide/vue";
import { computed, onMounted, reactive, ref } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { json, message } from "@/lib/api";
import PlaceWebsite from "@/components/PlaceWebsite.vue";
import PlaceContacts from "@/components/PlaceContacts.vue";
import { placeLabels } from "@/lib/place-labels";
import type { PlaceRecord } from "../../src/types";

type Row = { record: PlaceRecord; country: string; category: string; scope: string };
type Page = { items: Row[]; hasNext: boolean };
type Config = { countries: { code: string; name: string }[]; categories: { slug: string; label: string }[] };

const initialFilters = { q: "", country: "", category: "", contact: "", missingPhone: "", website: "" };
const filters = reactive({ ...initialFilters });
const applied = ref({ ...initialFilters });
const activeFilters = computed(() => Object.values(applied.value).some(Boolean));
const config = ref<Config>();
const result = ref<Page>();
const page = ref(1);
const loading = ref(true);
const error = ref("");
const selectStyle = "h-11 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm font-normal";

function countryName(code: string) {
  return config.value?.countries.find((item) => item.code === code)?.name ?? code.toUpperCase();
}
function categoryName(slug: string) {
  return config.value?.categories.find((item) => item.slug === slug)?.label ?? slug;
}

function location(item: Row) {
  return [item.record.city, item.record.state, item.country === "xx" ? "" : countryName(item.country)]
    .filter((value, index, values) => value && values.indexOf(value) === index).join(", ") || "—";
}

async function load(nextPage = 1) {
  loading.value = true;
  error.value = "";
  page.value = nextPage;
  try {
    if (!config.value) config.value = await json<Config>("/api/config");
    const params = new URLSearchParams({ ...applied.value, page: String(nextPage) });
    result.value = await json<Page>(`/api/data?${params}`);
  } catch (failure) {
    error.value = message(failure);
  } finally {
    loading.value = false;
  }
}

function applyFilters() {
  applied.value = { ...filters, q: filters.q.trim() };
  void load();
}
function resetFilters() {
  Object.assign(filters, initialFilters);
  applyFilters();
}

onMounted(() => void load());
</script>

<template>
  <section class="mx-auto w-full max-w-7xl px-4 pt-7 pb-10 sm:px-8 sm:pt-10" aria-labelledby="data-title">
    <h1 id="data-title" class="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">Data scraping</h1>

    <form class="mt-6 rounded-xl border bg-card p-4 sm:p-5" @submit.prevent="applyFilters">
      <fieldset :disabled="loading" class="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1.6fr)_repeat(2,minmax(0,1fr))]">
        <label class="grid min-w-0 gap-1.5 text-sm font-semibold" for="data-query">
          Cari data
          <Input id="data-query" v-model="filters.q" class="h-11 font-normal" type="search"
            maxlength="150" placeholder="Nama, alamat, atau kontak" />
        </label>
        <div class="grid min-w-0 gap-1.5">
          <label class="text-sm font-semibold" for="data-country">Negara</label>
          <select id="data-country" v-model="filters.country" :class="selectStyle">
            <option value="">Semua negara</option>
            <option v-for="item in config?.countries" :key="item.code" :value="item.code">{{ item.name }}</option>
          </select>
        </div>
        <div class="grid min-w-0 gap-1.5">
          <label class="text-sm font-semibold" for="data-category">Kategori</label>
          <select id="data-category" v-model="filters.category" :class="selectStyle">
            <option value="">Semua kategori</option>
            <option v-for="item in config?.categories" :key="item.slug" :value="item.slug">{{ item.label }}</option>
          </select>
        </div>
        <fieldset class="min-w-0 sm:col-span-2 xl:col-span-3">
          <legend class="text-sm font-semibold">Kontak dan situs</legend>
          <div class="flex flex-wrap gap-x-4">
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input v-model="filters.missingPhone" type="checkbox" true-value="1" false-value="" class="size-4 accent-primary" />
              Tanpa nomor HP/telepon
            </label>
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input v-model="filters.contact" type="checkbox" true-value="email" false-value="" class="size-4 accent-primary" />
              Punya email
            </label>
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" :checked="filters.website === 'yes'" class="size-4 accent-primary"
                @change="filters.website = filters.website === 'yes' ? '' : 'yes'" />
              Punya website
            </label>
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" :checked="filters.website === 'no'" class="size-4 accent-primary"
                @change="filters.website = filters.website === 'no' ? '' : 'no'" />
              Tanpa website
            </label>
          </div>
        </fieldset>
        <div class="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3">
          <Button type="submit" class="h-11"><Search aria-hidden="true" /> Terapkan filter</Button>
          <Button type="button" variant="outline" class="h-11" @click="resetFilters">Reset</Button>
        </div>
      </fieldset>
    </form>

    <div class="mt-4 min-w-0 rounded-xl border bg-card" :aria-busy="loading">
      <p v-if="loading" class="p-4 text-sm text-muted-foreground sm:p-5" role="status">Memuat data…</p>
      <div v-else-if="error" class="flex flex-wrap items-center gap-3 p-4 sm:p-5">
        <p class="text-sm text-destructive" role="alert">{{ error }}</p>
        <Button variant="outline" @click="load(page)">Coba lagi</Button>
      </div>
      <p v-else-if="!result?.items.length" class="p-4 text-sm text-muted-foreground sm:p-5">
        {{ activeFilters ? "Tidak ada hasil yang cocok. Ubah atau reset filter." : "Belum ada hasil scraping di halaman ini." }}
        <a v-if="!activeFilters && page === 1" class="ml-1 font-semibold text-primary underline" href="/">Buka pencarian</a>
      </p>

      <table v-else class="w-full table-fixed text-left text-sm">
        <caption class="sr-only">Hasil scraping akun</caption>
        <thead class="border-b bg-muted text-muted-foreground">
          <tr>
            <th scope="col" class="w-[68%] px-3 py-3 font-semibold sm:w-[42%] sm:px-5 lg:w-[26%]">Nama</th>
            <th scope="col" class="hidden w-[20%] px-2 py-3 font-semibold lg:table-cell">Lokasi</th>
            <th scope="col" class="hidden w-[38%] px-2 py-3 font-semibold sm:table-cell lg:w-[24%]">Kontak</th>
            <th scope="col" class="hidden w-[18%] px-2 py-3 font-semibold lg:table-cell">Website</th>
            <th scope="col" class="px-3 py-3 text-right font-semibold sm:px-5"><span class="sr-only">Tindakan</span></th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="item in result.items" :key="JSON.stringify([item.scope, item.category, item.record.place_id])">
            <td class="px-3 py-3 align-top wrap-anywhere sm:px-5">
              <p class="font-semibold">{{ item.record.name }}</p>
              <p class="mt-1 text-muted-foreground">{{ categoryName(item.category) }}</p>
              <p v-if="item.record.rating != null || item.record.review_count != null" class="mt-1 text-muted-foreground">
                <span v-if="item.record.rating != null" aria-label="Rating bintang">★ {{ item.record.rating }}</span>
                <span v-if="item.record.review_count != null"> · {{ item.record.review_count.toLocaleString("id-ID") }} ulasan</span>
              </p>
              <p class="mt-1 text-muted-foreground lg:hidden">
                {{ location(item) }}
              </p>
              <div v-if="item.record.website" class="mt-1 lg:hidden"><PlaceWebsite :value="item.record.website" /></div>
              <div class="mt-1 sm:hidden">
                <PlaceContacts :email="item.record.email" :emails="item.record.emails" :phone="item.record.phone" :country="item.country" />
              </div>
            </td>
            <td class="hidden px-2 py-3 align-top wrap-anywhere text-muted-foreground lg:table-cell">
              {{ location(item) }}
            </td>
            <td class="hidden px-2 py-3 align-top wrap-anywhere sm:table-cell">
              <PlaceContacts :email="item.record.email" :emails="item.record.emails" :phone="item.record.phone" :country="item.country" />
              <span v-if="!item.record.email && !item.record.emails?.length && !item.record.phone" class="text-muted-foreground">—</span>
            </td>
            <td class="hidden px-2 py-3 align-top lg:table-cell">
              <PlaceWebsite v-if="item.record.website" :value="item.record.website" />
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td class="px-3 py-3 text-right align-top sm:px-5">
              <Sheet>
                <SheetTrigger as-child>
                  <Button variant="ghost" class="min-h-11" :aria-label="`Detail ${item.record.name}`">Detail</Button>
                </SheetTrigger>
                <SheetContent class="w-full overflow-y-auto sm:max-w-md">
                  <SheetHeader class="pr-10">
                    <SheetTitle class="wrap-anywhere">{{ item.record.name }}</SheetTitle>
                    <SheetDescription>{{ categoryName(item.category) }} · {{ countryName(item.country) }}</SheetDescription>
                  </SheetHeader>
                  <dl class="grid gap-x-4 gap-y-2 px-4 pb-5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
                    <template v-for="(label, field) in placeLabels" :key="field">
                      <dt class="font-semibold">{{ label }}</dt>
                      <dd class="wrap-anywhere text-muted-foreground">{{ (Array.isArray(item.record[field]) ? item.record[field].join(", ") : item.record[field]) || "—" }}</dd>
                    </template>
                  </dl>
                </SheetContent>
              </Sheet>
            </td>
          </tr>
        </tbody>
      </table>

      <nav v-if="!error && result && (page > 1 || result.hasNext)" aria-label="Halaman hasil"
        class="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-3 sm:px-5">
        <span class="text-sm text-muted-foreground" role="status">Halaman {{ page }}</span>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" class="min-h-11" :disabled="loading || page === 1" @click="load(page - 1)">Sebelumnya</Button>
          <Button variant="outline" class="min-h-11" :disabled="loading || !result.hasNext" @click="load(page + 1)">Berikutnya</Button>
        </div>
      </nav>
    </div>
  </section>
</template>
