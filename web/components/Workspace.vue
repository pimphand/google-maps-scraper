<script setup lang="ts">
import { ArrowRight, Download, RefreshCw } from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { json, message, request } from "@/lib/api";
import { placeLabels as labels } from "@/lib/place-labels";
import type { PlaceRecord } from "../../src/types";

type Config = {
  categories: { slug: string; label: string }[];
  defaultCategory: string;
};
type Job = {
  country: string; category: string; categoryLabel?: string; action: "scrape" | "enrich";
  status: "running" | "complete" | "captcha" | "failed"; log: string;
};
type Page = { items: { record: PlaceRecord }[]; hasNext: boolean };
const statusLabels = { running: "Berjalan", complete: "Selesai", captcha: "Dijeda", failed: "Gagal" };
const config = ref<Config>();
const category = ref("");
const mapsUrl = ref("");
const maxPlaces = ref<string | number>("");
const headed = ref(false);
const job = ref<Job | null>(null);
const connected = ref(false);
const pending = ref(false);
const scrapeFeedback = ref("");
const resultFeedback = ref("");
const feedbackError = ref(false);
const entries = ref<PlaceRecord[]>([]);
const nextPage = ref<number | null>(null);
const resultLoading = ref(false);
const resultError = ref("");
const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const selectedCategory = computed(() => config.value?.categories.find(
  ({ label, slug }) => [label, slug].some((value) => normalize(value) === normalize(category.value)),
));
const busy = computed(() => !connected.value || pending.value || job.value?.status === "running");
let timeout: ReturnType<typeof setTimeout>;
let disposed = false;
let loadVersion = 0;

async function loadResults(page = 1) {
  const version = ++loadVersion;
  const selected = selectedCategory.value;
  resultLoading.value = Boolean(selected);
  resultError.value = "";
  if (page === 1 || !selected) {
    entries.value = [];
    nextPage.value = null;
  }
  if (!selected) return;
  try {
    const query = new URLSearchParams({ category: selected.slug, page: String(page) });
    const { items, hasNext } = await json<Page>(`/api/data?${query}`);
    if (version !== loadVersion) return;
    const records = items.map(({ record }) => record);
    entries.value = page > 1 ? [...entries.value, ...records] : records;
    nextPage.value = hasNext ? page + 1 : null;
  } catch (failure) {
    if (version === loadVersion) resultError.value = message(failure);
  } finally {
    if (version === loadVersion) resultLoading.value = false;
  }
}

async function refresh() {
  try {
    if (!config.value) {
      const settings = await json<Config>("/api/config");
      const last = await json<Job | null>("/api/job");
      config.value = settings;
      category.value = last?.categoryLabel ??
        settings.categories.find(({ slug }) => slug === (last?.category ?? settings.defaultCategory))?.label ?? "";
      job.value = last;
    } else if (!pending.value) {
      const last = await json<Job | null>("/api/job");
      if (!pending.value) {
        if (job.value?.status === "running" && last?.status !== "running") void loadResults();
        job.value = last;
      }
    }
    connected.value = true;
  } catch {
    connected.value = false;
  } finally {
    if (!disposed) timeout = setTimeout(refresh, 1500);
  }
}

async function run(action: "scrape" | "enrich" | "export") {
  if (busy.value) return;
  pending.value = true;
  const feedback = action === "scrape" ? scrapeFeedback : resultFeedback;
  feedbackError.value = false;
  scrapeFeedback.value = "";
  resultFeedback.value = "";
  feedback.value = action === "export" ? "Menyiapkan CSV…" : "Mengirim permintaan…";
  const selection = { categoryName: category.value.trim() };
  try {
    if (action === "export") {
      const response = await request("/api/export", selection);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "hasil.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      feedback.value = `Unduhan dimulai · ${response.headers.get("X-Row-Count")} baris.`;
    } else {
      job.value = await json<Job>("/api/job", {
        ...selection, action, headed: headed.value,
        mapsUrl: mapsUrl.value.trim() || undefined,
        maxPlaces: maxPlaces.value === "" ? undefined : Number(maxPlaces.value),
      });
      if (action === "scrape" && config.value && !config.value.categories.some(({ slug }) => slug === job.value?.category)) {
        config.value.categories.push({ slug: job.value.category, label: job.value.categoryLabel ?? selection.categoryName });
      }
      feedback.value = "";
    }
  } catch (failure) {
    feedbackError.value = true;
    feedback.value = message(failure);
  } finally {
    pending.value = false;
  }
}
watch(selectedCategory, () => { resultFeedback.value = ""; void loadResults(); });
onMounted(refresh);
onUnmounted(() => { disposed = true; clearTimeout(timeout); });
</script>

<template>
  <section class="mx-auto w-full max-w-7xl px-4 pt-7 pb-10 sm:px-8 sm:pt-10" aria-labelledby="heading">
    <h1 id="heading" class="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">Temukan calon klien</h1>
    <p class="mt-2 text-muted-foreground">Kumpulkan data dari Google Maps dan lengkapi kontak bisnis.</p>
    <p v-if="!connected" class="mt-3 text-sm text-destructive" role="status">{{ config ? "Koneksi terputus. Mencoba menyambung kembali…" : "Menghubungkan ke dashboard…" }}</p>

    <div class="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section class="min-w-0 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="settings-title">
        <h2 id="settings-title" class="text-lg font-bold">Pengaturan pencarian</h2>
        <form class="mt-4" @submit.prevent="run('scrape')">
          <fieldset :disabled="busy || !config" class="min-w-0 disabled:opacity-70">
            <div class="grid gap-3 min-[530px]:grid-cols-2">
              <div class="grid min-w-0 gap-1.5">
                <label for="category" class="text-sm font-semibold">Kategori</label>
                <Input id="category" v-model="category" class="h-11" list="category-options"
                  maxlength="80" required autocomplete="off" aria-describedby="category-help" />
                <datalist id="category-options">
                  <option v-for="item in config?.categories" :key="item.slug" :value="item.label" />
                </datalist>
              </div>
              <label class="grid min-w-0 gap-1.5 text-sm font-semibold" for="limit">Batas hasil
                <Input id="limit" v-model="maxPlaces" class="h-11 font-normal" type="number" min="1" step="1" inputmode="numeric" placeholder="Batas bawaan" />
              </label>
              <div class="grid min-w-0 gap-1.5 min-[530px]:col-span-2">
                <label for="maps-url" class="text-sm font-semibold">Tautan Google Maps</label>
                <Input id="maps-url" v-model="mapsUrl" class="h-11" type="url" required maxlength="2000" aria-describedby="maps-url-help" spellcheck="false" />
                <p id="maps-url-help" class="text-sm text-muted-foreground">Tautan menentukan kata kunci dan area pencarian.</p>
              </div>
            </div>
            <label class="my-2 flex min-h-11 items-center gap-2 text-sm font-medium">
              <input v-model="headed" type="checkbox" class="size-4 accent-primary" /> Tampilkan jendela Chromium
            </label>
            <Button type="submit" class="h-11">{{ job?.status === "running" && job.action === "scrape" ? "Sedang scraping…" : "Mulai scraping" }} <ArrowRight aria-hidden="true" /></Button>
          </fieldset>
        </form>
        <p v-if="scrapeFeedback" class="mt-3 text-sm" :class="feedbackError ? 'text-destructive' : 'text-muted-foreground'" role="status">{{ scrapeFeedback }}</p>
      </section>

      <section class="flex min-w-0 flex-col rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="activity-title">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="activity-title" class="text-lg font-bold">Aktivitas proses</h2>
          <span class="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground" role="status">{{ job ? statusLabels[job.status] : "Menunggu" }}</span>
        </div>
        <p class="mt-2 text-sm wrap-anywhere text-muted-foreground">
          <template v-if="job">{{ job.action === "scrape" ? "Scraping" : "Pengayaan" }} · {{ job.categoryLabel || job.category }}. </template>
          {{ job?.status === "captcha" ? "Periksa log. Gunakan Chromium jika CAPTCHA perlu diselesaikan." : job?.status === "failed" ? "Periksa log sebelum mencoba kembali." : "" }}
        </p>
        <pre id="log" tabindex="0" aria-label="Log proses" class="mt-3 min-h-44 max-h-88 w-full flex-1 overflow-auto rounded-lg bg-[#182a25] p-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-[#d9eddb]">{{ job?.log || (job ? "Menunggu log dari proses…" : "Belum ada proses yang dijalankan.") }}</pre>
      </section>
    </div>
  </section>
</template>
