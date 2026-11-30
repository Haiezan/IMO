"use strict";
const CACHE="math-atlas-offline-v1", OFFLINE="/atlas-offline.html";
self.addEventListener("install", event=>event.waitUntil(caches.open(CACHE).then(c=>c.add(OFFLINE))));
self.addEventListener("activate", event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("math-atlas-offline-")&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener("fetch", event=>{
  const request=event.request, url=new URL(request.url);
  if(request.mode!=="navigate"||request.method!=="GET"||url.origin!==self.location.origin||!["/","/index.html","/oral","/admin","/login"].includes(url.pathname))return;
  event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE)));
});
