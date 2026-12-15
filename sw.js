'use strict';
const PREFIX='lac-notes:'+self.registration.scope+':', CACHE=PREFIX+'0.2.8-r1', ASSETS=['./','./index.html','./style.css','./app.js','./reminders.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS.map(p=>new Request(new URL(p,self.registration.scope),{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;const url=new URL(e.request.url);if(url.origin!==self.location.origin||!ASSETS.some(p=>new URL(p,self.registration.scope).href===url.href))return;e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(e.request)||fetch(e.request);})());});
function safeNoteId(value){return typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value)?value:null;}
function noteIdFromTag(tag){const match=typeof tag==='string'&&tag.match(/^lac-note-([a-zA-Z0-9_-]{1,128}):[0-9]+$/);return match?safeNoteId(match[1]):null;}
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{
 const id=safeNoteId(e.notification.data?.noteId)||noteIdFromTag(e.notification.tag);
 const target=new URL(self.registration.scope);if(id)target.hash='note='+id;
 const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const client=list.find(c=>c.url.startsWith(self.registration.scope));
 if(client){await client.focus();if(id)client.postMessage({type:'lac-open-note',noteId:id});return;}
 return self.clients.openWindow(target.href);
})());});

self.addEventListener('push',e=>{let d={};try{d=e.data?.json()||{};}catch{}const body=typeof d.body==='string'&&d.body?d.body.slice(0,300):'Você tem um lembrete. Toque para abrir o LAC Notes.';const tag=typeof d.tag==='string'&&d.tag.startsWith('lac-note-')?d.tag.slice(0,250):'lac-push-reminder';e.waitUntil(self.registration.showNotification('LAC Notes — Lembrete',{body,tag,icon:new URL('icon-192.png',self.registration.scope).href,renotify:false,data:{noteId:safeNoteId(d.noteId)||noteIdFromTag(tag)}}));});
