<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Button } from "@/components/ui/button";
import { json, message, type Account } from "@/lib/api";

const accounts = ref<(Account & { created_at: string })[]>([]);
const loading = ref(true);
const error = ref("");
const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });

async function load() {
  error.value = "";
  loading.value = true;
  try { accounts.value = await json("/api/admin/accounts"); }
  catch (failure) { error.value = message(failure); }
  finally { loading.value = false; }
}
onMounted(load);
</script>

<template>
  <section aria-labelledby="admin-title" class="mx-auto w-full max-w-5xl p-4 sm:p-8">
    <h1 id="admin-title" class="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">Kelola akun</h1>
    <p class="mt-2 max-w-xl text-muted-foreground">Lihat akun yang terdaftar beserta perannya.</p>
    <p v-if="loading" class="mt-6 text-muted-foreground" role="status">Memuat akun…</p>
    <div v-else-if="error" class="mt-6 flex flex-wrap items-center gap-3">
      <p class="text-destructive" role="alert">{{ error }}</p>
      <Button variant="outline" @click="load">Coba lagi</Button>
    </div>
    <p v-else-if="!accounts.length" class="mt-6 text-muted-foreground">Belum ada akun terdaftar.</p>
    <ul v-else class="mt-6 divide-y rounded-xl border bg-card">
      <li v-for="account in accounts" :key="account.id" class="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_10rem_10rem] sm:items-center">
        <span class="font-semibold wrap-anywhere">{{ account.email }}</span>
        <span class="w-fit rounded-full bg-secondary px-2.5 py-1 text-sm text-secondary-foreground">{{ account.role === "admin" ? "Administrator" : "Pengguna" }}</span>
        <time class="text-sm text-muted-foreground" :datetime="account.created_at">{{ date.format(new Date(account.created_at)) }}</time>
      </li>
    </ul>
  </section>
</template>
