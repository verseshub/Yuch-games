/* Studio Yuch PWA protocol 4: network-first navigation, scoped cache, exact build handshake. */
const YUCH_SW_PROTOCOL=4;
const VERSION="1.13.0";
const PREFIX='yuch:'+self.registration.scope+':';
const CACHE=PREFIX+VERSION;
const DOC=new URL('index.html',self.registration.scope).href;
const ROOT=new URL('./',self.registration.scope).href;
const REQUIRED=["./index.html","./art/buttercups.png","./art/checkers.png","./art/chess.png","./art/domino.png","./art/durak.png","./art/memento.png","./club-online.css","./club-online.js","./club-shared.js","./club.css","./club.js","./games/buttercups/index.html","./games/checkers/index.html","./games/chess/ENGINE-LICENSES.txt","./games/chess/Stockfish-Copying.txt","./games/chess/chess-network.js","./games/chess/crazy-fallback.js","./games/chess/fairy/AUTHORS","./games/chess/fairy/Copying.txt","./games/chess/fairy/bridge.js","./games/chess/fairy/stockfish.js","./games/chess/fairy/stockfish.wasm","./games/chess/fairy/stockfish.worker.js","./games/chess/firebase-config.js","./games/chess/index.html","./games/chess/stockfish-19-lite-single.js","./games/chess/stockfish-19-lite-single.wasm","./games/chess/yuch-network.css","./games/chess/yuch-network.js","./games/domino/index.html","./games/durak/index.html","./games/memento/index.html","./music/duck-dance.mp3","./music/libertango.mp3","./music/pulp-fiction.mp3","./music/ragtime.mp3","./music/the-toy.mp3","./music/yakety-sax.mp3","./yuch-analytics.js"];
const OPTIONAL=["./yuch-icons/1.13.0/icon-192.png","./icon-192.png","./yuch-icons/1.13.0/icon-512.png","./icon-512.png","./yuch-icons/1.13.0/apple-touch-icon.png","./apple-touch-icon.png","./yuch-icons/1.13.0/favicon-32.png","./favicon-32.png","./yuch-icons/1.13.0/favicon-16.png","./favicon-16.png","./yuch-icons/1.13.0/favicon.ico","./favicon.ico","./yuch-icons/1.13.0/icon-maskable.png","./icon-maskable.png","./manifest.webmanifest"];
const absolute=p=>new URL(p,self.registration.scope).href;
const NAV_TIMEOUT=1500;
const network=async request=>{
 const controller=new AbortController();let timer;
 try{return await Promise.race([fetch(request,{cache:'no-store',signal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Network timeout'));},NAV_TIMEOUT);})]);}
 finally{clearTimeout(timer);}
};
const sameBuild=async response=>{
 if(!response||!response.ok)return false;
 const html=await response.clone().text();
 return html.includes('name="yuch-version" content="'+VERSION+'"');
};
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{
  const response=await fetch(DOC,{cache:'reload'});
  if(!await sameBuild(response))throw new Error('Wrong or unavailable release document');
  await cache.put(ROOT,response.clone());
  await cache.put(DOC,response);
  for(const path of REQUIRED){const url=absolute(path);if(url!==DOC){const r=await fetch(url,{cache:'reload'});if(!r.ok)throw new Error('Required resource '+path);await cache.put(url,r);}}
  await Promise.all(OPTIONAL.map(async path=>{try{const url=absolute(path);const r=await fetch(url,{cache:'reload'});if(r.ok)await cache.put(url,r);}catch(e){console.warn('Optional icon/manifest unavailable',path);}}));
  await self.skipWaiting();
 }catch(error){await caches.delete(CACHE);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{if(event.data==='YUCH_VERSION'&&event.ports[0])event.ports[0].postMessage({version:VERSION,cache:CACHE,protocol:YUCH_SW_PROTOCOL});});
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET')return;
 const url=new URL(request.url);if(!url.href.startsWith(ROOT))return;
 if(request.mode==='navigate'){
  const path=url.origin+url.pathname;
  const subgame=REQUIRED.find(p=>/^\.\/games\/[^/]+\/index\.html$/.test(p)&&(path===absolute(p)||path===absolute(p.replace(/index\.html$/,''))));
  if(subgame){event.respondWith((async()=>{const cache=await caches.open(CACHE);return (await cache.match(absolute(subgame)))||Response.error();})());return;}
  if(path!==ROOT&&path!==DOC)return; // do not replace arbitrary 404s with the game
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE);
   // Never serve an old page first when online; never mix a new document into an old release cache.
   const cached=await cache.match(DOC);
   if(cached&&self.navigator?.onLine===false)return cached;
   try{const response=await network(request);if(response.ok){if(await sameBuild(response)){await cache.put(DOC,response.clone());await cache.put(ROOT,response.clone());return response;}if(!cached)return response; // retain an atomic release until the new worker activates
   }if(!cached&&response.status<500)return response;}catch(e){}
   return (await cache.match(DOC))||Response.error();
  })());return;
 }
 const known=[...REQUIRED,...OPTIONAL].map(absolute).includes(url.href);
 if(!known)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  // Version-local cache first: JS/WASM/audio must match the controlled release.
  const hit=await cache.match(request,{ignoreVary:true});
  if(!hit){if(REQUIRED.map(absolute).includes(url.href))return Response.error();try{return await network(request);}catch(e){return Response.error();}}
  const range=request.headers.get('range');
  if(range){const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match)return hit;const bytes=await hit.arrayBuffer();const total=bytes.byteLength;let start=match[1]?Number(match[1]):Math.max(0,total-Number(match[2]));let end=match[1]&&match[2]?Math.min(total-1,Number(match[2])):total-1;if(start>=total||end<start)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});return new Response(bytes.slice(start,end+1),{status:206,headers:{'Content-Type':hit.headers.get('Content-Type')||'application/octet-stream','Content-Range':`bytes ${start}-${end}/${total}`,'Content-Length':String(end-start+1),'Accept-Ranges':'bytes'}});}
  return hit;
 })());
});
