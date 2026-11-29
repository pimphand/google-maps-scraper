<script setup lang="ts">
import { LogOut, MapPin, Search, Table2, Users } from "@lucide/vue";
import { ref } from "vue";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from "@/components/ui/sidebar";
import { json, message, type Account } from "@/lib/api";

defineProps<{ account: Account; route: string }>();
const signingOut = ref(false);
const error = ref("");

async function logout() {
  signingOut.value = true;
  error.value = "";
  try {
    await json("/api/logout", {});
    window.location.replace("/login");
  } catch (failure) {
    error.value = message(failure);
    signingOut.value = false;
  }
}
</script>

<template>
  <Sidebar collapsible="icon" variant="inset">
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton as-child size="lg" tooltip="Google Maps Scraper">
            <a href="/">
              <span class="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
                <MapPin class="size-4" aria-hidden="true" />
              </span>
              <span class="truncate font-bold">Google Maps Scraper</span>
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Ruang kerja</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton as-child :is-active="route === '/'" tooltip="Pencarian">
              <a href="/" :aria-current="route === '/' ? 'page' : undefined"><Search aria-hidden="true" /> <span>Pencarian</span></a>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton as-child :is-active="route === '/data'" tooltip="Data">
              <a href="/data" :aria-current="route === '/data' ? 'page' : undefined"><Table2 aria-hidden="true" /> <span>Data</span></a>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem v-if="account.role === 'admin'">
            <SidebarMenuButton as-child :is-active="route === '/admin'" tooltip="Kelola akun">
              <a href="/admin" :aria-current="route === '/admin' ? 'page' : undefined"><Users aria-hidden="true" /> <span>Kelola akun</span></a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter>
      <p class="truncate px-2 text-sm text-muted-foreground group-data-[collapsible=icon]:hidden" :title="account.email">{{ account.email }}</p>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton tooltip="Keluar" :disabled="signingOut" @click="logout">
            <LogOut aria-hidden="true" /> <span>{{ signingOut ? "Keluar…" : "Keluar" }}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <p v-if="error" class="px-2 text-sm text-destructive" role="alert">{{ error }}</p>
    </SidebarFooter>
    <SidebarRail />
  </Sidebar>
</template>
