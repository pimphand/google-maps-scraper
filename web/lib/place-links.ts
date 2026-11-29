import { isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import {
  siFacebook, siInstagram, siLinktree, siPinterest, siSnapchat, siTelegram, siThreads,
  siTiktok, siWhatsapp, siX, siYoutube,
} from "simple-icons";

const brands = [
  { label: "Instagram", hosts: ["instagram.com"], icon: siInstagram },
  { label: "TikTok", hosts: ["tiktok.com"], icon: siTiktok },
  { label: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"], icon: siFacebook },
  { label: "YouTube", hosts: ["youtube.com", "youtu.be"], icon: siYoutube },
  { label: "X", hosts: ["x.com", "twitter.com"], icon: siX },
  { label: "Threads", hosts: ["threads.net", "threads.com"], icon: siThreads },
  { label: "WhatsApp", hosts: ["wa.me", "whatsapp.com"], icon: siWhatsapp },
  { label: "Telegram", hosts: ["t.me", "telegram.me"], icon: siTelegram },
  { label: "Pinterest", hosts: ["pinterest.com", "pin.it"], icon: siPinterest },
  { label: "Snapchat", hosts: ["snapchat.com"], icon: siSnapchat },
  { label: "Linktree", hosts: ["linktr.ee"], icon: siLinktree },
  { label: "LinkedIn", hosts: ["linkedin.com"], icon: null },
];

export function websiteLink(value: string | null) {
  if (!value) return;
  const raw = value.trim();
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const brand = brands.find(({ hosts }) => hosts.some((domain) => host === domain || host.endsWith(`.${domain}`)));
  return {
    href: url.href, domain: host.replace(/^www\./, ""), label: brand?.label ?? "Situs web",
    path: brand?.icon?.path ?? null, linkedin: brand?.label === "LinkedIn",
  };
}

export function phoneLink(value: string | null, country: string) {
  const raw = value?.trim();
  if (!raw) return;
  const code = country.toUpperCase() as CountryCode;
  const phone = parsePhoneNumberFromString(raw, {
    defaultCountry: isSupportedCountry(code) ? code : undefined, extract: false,
  });
  if (!phone?.isValid()) return { label: "Telepon", href: null, mobile: false };
  if (phone.getType() === "MOBILE" && !phone.ext) {
    return { label: "WhatsApp", href: `https://wa.me/${phone.number.slice(1)}`, mobile: true };
  }
  return { label: phone.getType() === "FIXED_LINE" ? "Telepon kabel" : "Telepon", href: phone.getURI(), mobile: false };
}
