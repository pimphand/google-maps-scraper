<script setup lang="ts">
import { computed } from "vue";
import { Mail, Phone } from "@lucide/vue";
import { siWhatsapp } from "simple-icons";
import { phoneLink } from "@/lib/place-links";

const props = defineProps<{ email: string | null; emails?: string[]; phone: string | null; country: string }>();
const email = computed(() => props.email?.trim() || props.emails?.find((entry) => entry.trim())?.trim());
const emailHref = computed(() => email.value && /^[^\s@?#&]+@[^\s@?#&]+\.[^\s@?#&]+$/.test(email.value)
  ? `mailto:${email.value}` : null);
const contact = computed(() => phoneLink(props.phone, props.country));
</script>

<template>
  <div v-if="email || contact" class="grid gap-1">
    <component v-if="email" :is="emailHref ? 'a' : 'span'" :href="emailHref ?? undefined"
      class="flex min-h-6 items-start gap-1.5 text-primary underline-offset-2 hover:underline" :aria-label="`Email: ${email}`">
      <Mail class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span class="min-w-0 wrap-anywhere">{{ email }}</span>
    </component>
    <component v-if="contact" :is="contact.href ? 'a' : 'span'" :href="contact.href ?? undefined"
      :target="contact.mobile ? '_blank' : undefined" :rel="contact.mobile ? 'noopener noreferrer' : undefined"
      class="flex min-h-6 items-start gap-1.5 text-primary underline-offset-2 hover:underline"
      :aria-label="`${contact.label}: ${phone}`">
      <svg v-if="contact.mobile" class="mt-0.5 size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path :d="siWhatsapp.path" />
      </svg>
      <Phone v-else class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span class="min-w-0 wrap-anywhere">{{ phone }}</span>
    </component>
  </div>
</template>
