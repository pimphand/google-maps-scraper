<script setup lang="ts">
import { ArrowRight, MapPin } from "@lucide/vue";
import { ref } from "vue";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { json, message } from "@/lib/api";

const props = defineProps<{ register: boolean }>();
const email = ref("");
const password = ref("");
const busy = ref(false);
const error = ref("");

async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await json(props.register ? "/api/register" : "/api/login", { email: email.value, password: password.value });
    window.location.replace("/");
  } catch (failure) {
    error.value = message(failure);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="mx-auto grid min-h-svh max-w-5xl content-center px-4 py-8 sm:px-7">
    <Card class="overflow-hidden p-0">
      <CardContent class="grid p-0 md:grid-cols-2">
        <form class="p-6 sm:p-10" @submit.prevent="submit">
          <FieldGroup>
            <div class="flex items-center gap-2 text-sm font-bold text-primary">
              <MapPin class="size-5" aria-hidden="true" /> Google Maps Scraper
            </div>
            <div>
              <h1 class="text-3xl font-bold tracking-tight">{{ register ? "Buat akun" : "Masuk ke dashboard" }}</h1>
              <p class="mt-2 text-sm text-muted-foreground">
                {{ register ? "Simpan hasil pencarian di akunmu sendiri." : "Lanjutkan pencarian dan lihat hasil yang tersimpan." }}
              </p>
            </div>
            <Field>
              <FieldLabel for="email">Email</FieldLabel>
              <Input id="email" v-model="email" class="h-11" type="email" autocomplete="username" maxlength="254" required />
            </Field>
            <Field>
              <FieldLabel for="password">Kata sandi</FieldLabel>
              <Input id="password" v-model="password" class="h-11" type="password"
                :autocomplete="register ? 'new-password' : 'current-password'" :minlength="register ? 12 : undefined"
                maxlength="128" :aria-describedby="register ? 'password-help' : undefined" required />
              <FieldDescription v-if="register" id="password-help">Minimal 12 karakter.</FieldDescription>
            </Field>
            <p v-if="error" class="text-sm font-medium text-destructive" role="alert">{{ error }}</p>
            <Field>
              <Button type="submit" class="h-11 justify-between" :disabled="busy">
                {{ busy ? "Memproses…" : register ? "Buat akun" : "Masuk" }}
                <ArrowRight aria-hidden="true" />
              </Button>
            </Field>
            <FieldDescription>
              {{ register ? "Sudah punya akun?" : "Belum punya akun?" }}
              <a :href="register ? '/login' : '/register'" class="ml-1 font-semibold text-primary">
                {{ register ? "Masuk" : "Daftar" }}
              </a>
            </FieldDescription>
          </FieldGroup>
        </form>
        <div class="auth-side hidden flex-col justify-end gap-5 p-12 text-white md:flex">
          <div class="grid size-14 place-items-center rounded-xl border border-white/40 bg-white/10">
            <MapPin class="size-7" aria-hidden="true" />
          </div>
          <p class="max-w-70 text-4xl leading-tight font-semibold tracking-tight">Temukan calon klien di Google Maps</p>
          <p class="max-w-72 text-sm text-green-100">Kumpulkan data bisnis, lengkapi kontak, dan ekspor hasil ke CSV.</p>
        </div>
      </CardContent>
    </Card>
  </main>
</template>
