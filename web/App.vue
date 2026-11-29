<script setup lang="ts">
import { onMounted, ref } from "vue";
import LoginForm from "./components/blocks/login-04/components/LoginForm.vue";
import AppSidebar from "./components/AppSidebar.vue";
import PlacesData from "./components/PlacesData.vue";
import Workspace from "./components/Workspace.vue";
import AdminAccounts from "./components/AdminAccounts.vue";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { json, message, type Account } from "@/lib/api";

const account = ref<Account | null>(null);
const loading = ref(true);
const error = ref("");
const route = window.location.pathname;
const admin = route === "/admin";
const authRoute = route === "/login" || route === "/register";

async function load() {
  loading.value = true;
  error.value = "";
  try {
    account.value = await json<Account | null>("/api/session");
    if (!account.value && !authRoute) window.location.replace("/login");
    else if (account.value && authRoute) window.location.replace("/");
  } catch (failure) {
    error.value = message(failure);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>

<template>
  <main v-if="loading || error" class="grid min-h-svh place-content-center gap-3 p-6">
    <p v-if="loading" role="status">Memeriksa sesi…</p>
    <template v-else>
      <p role="alert" class="text-destructive">{{ error }}</p>
      <Button variant="outline" @click="load">Coba lagi</Button>
    </template>
  </main>
  <LoginForm v-else-if="!account && authRoute" :register="route === '/register'" />
  <SidebarProvider v-else-if="account && !authRoute">
    <AppSidebar :account="account" :route="route" />
    <SidebarInset class="min-w-0 bg-background">
      <header class="flex min-h-14 items-center gap-3 border-b bg-card px-4">
        <SidebarTrigger class="size-11" aria-label="Tampilkan atau sembunyikan navigasi" />
        <span class="text-sm font-semibold">{{ admin ? "Administrasi" : "Ruang kerja" }}</span>
      </header>
      <AdminAccounts v-if="admin && account.role === 'admin'" />
      <section v-else-if="admin" class="p-6">
        <h1 class="text-2xl font-bold">Akses khusus administrator</h1>
        <a href="/" class="mt-3 inline-block text-primary underline">Kembali ke pencarian</a>
      </section>
      <PlacesData v-else-if="route === '/data'" />
      <Workspace v-else />
    </SidebarInset>
  </SidebarProvider>
</template>
