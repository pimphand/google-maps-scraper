<script setup lang="ts">
import { computed } from "vue";
import { BriefcaseBusiness, Globe } from "@lucide/vue";
import { websiteLink } from "@/lib/place-links";

const props = defineProps<{ value: string | null }>();
const link = computed(() => websiteLink(props.value));
</script>

<template>
  <a v-if="link" :href="link.href" target="_blank" rel="noopener noreferrer"
    class="inline-flex min-h-6 max-w-full items-start gap-1.5 text-primary underline-offset-2 hover:underline"
    :aria-label="`${link.label}: ${link.domain}`">
    <svg v-if="link.path" class="mt-0.5 size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path :d="link.path" />
    </svg>
    <BriefcaseBusiness v-else-if="link.linkedin" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <Globe v-else class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span class="min-w-0 wrap-anywhere">{{ link.domain }}</span>
  </a>
  <span v-else-if="value" class="text-muted-foreground wrap-anywhere">{{ value }}</span>
</template>
