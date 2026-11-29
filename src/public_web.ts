import { lookup } from "node:dns";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch, type RequestInit } from "undici";

function publicAddress(address: string) {
  return ipaddr.process(address).range() === "unicast";
}

const dispatcher = new Agent({
  connect: {
    lookup(host, options, callback) {
      lookup(host, { all: true, family: options.family }, (error, addresses) => {
        if (error) return callback(error, "", 0);
        const usable = addresses.filter(({ address }) => publicAddress(address));
        if (!usable.length) return callback(new Error("Alamat situs bukan alamat publik."), "", 0);
        if (options.all) return callback(null, usable);
        callback(null, usable[0].address, usable[0].family);
      });
    },
  },
});

export async function fetchPublicWebsite(input: string, options: RequestInit) {
  let url = new URL(input);
  for (let hop = 0; hop <= 5; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port ||
        (isIP(host) && !publicAddress(host))) {
      throw new Error("Pengayaan hanya dapat mengakses situs publik.");
    }
    const response = await fetch(url, { ...options, redirect: "manual", dispatcher });
    const location = response.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return response;
    await response.body?.cancel();
    url = new URL(location, url);
  }
  throw new Error("Terlalu banyak pengalihan situs.");
}
