// Deliberately cache only the game's own public runtime. No saves or images from the album.
const VERSION='384089dbbd0313',PREFIX='tide-letter-main-',KEY=PREFIX+VERSION
const ROOT=self.registration.scope
const ASSETS=['manifest.webmanifest','icon-192.png','icon-512.png','touch.png','audio/tide.mp3','audio/surf.mp3',...['0b','0s','1b','1s','2b','2s'].map(k=>'audio/'+k+'.mp3')]
const save=async (cache,path,r)=>{
 if(!r.ok||r.status!==200||r.redirected)throw Error('Resource unavailable')
 const kind=r.headers.get('content-type')||''
 if(path.endsWith('.mp3')&&!kind.startsWith('audio/'))throw Error('Invalid audio')
 if(path.endsWith('.png')&&!kind.startsWith('image/png'))throw Error('Invalid image')
 await cache.put(ROOT+path,r)
}
async function shell(){
 const cache=await caches.open(KEY)
 const existing=await cache.match(ROOT)
 if(!existing){
  for(const policy of ['force-cache','reload']){
   try{
    const page=await fetch(ROOT,{cache:policy})
    if(page.status===200&&!page.redirected&&(await page.clone().text()).includes('name="coast-build" content="'+VERSION+'"')){
     await save(cache,'',page)
     return
    }
   }catch{}
  }
  throw Error('Current game could not be cached')
 }
}
async function notify(){
 for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
  if(client.url.startsWith(ROOT))client.postMessage('tide-cache')
 }
}
let warming
async function warm(all){
 if(warming)return warming
 warming=(async()=>{
  const cache=await caches.open(KEY)
  if(!await cache.match(ROOT))return
  const queue=['audio/tide.mp3','icon-192.png','icon-512.png','touch.png','manifest.webmanifest']
  if(all&&!(self.navigator.connection&&self.navigator.connection.saveData))queue.push(...ASSETS.slice(5))
  async function load(){
   while(queue.length){
    const name=queue.shift()
    try{
     if(await cache.match(ROOT+name))continue
     const res=await fetch(ROOT+name,{cache:'force-cache'})
     await save(cache,name,res)
     if(name==='audio/tide.mp3')await notify()
    }catch{}
   }
  }
  await Promise.all([load(),load()])
  await notify()
 })()
 try{await warming}finally{warming=null}
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
 await shell()
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 await self.clients.claim()
 await notify()
 await Promise.all((await caches.keys()).filter(k=>k!==KEY&&k.startsWith(PREFIX)).map(k=>caches.delete(k)))
})()))
self.addEventListener('message',e=>{
 if((e.data==='warm'||e.data==='warmAll')&&e.source&&e.source.url.startsWith(ROOT))e.waitUntil(warm(e.data==='warmAll'))
})
function part(full,req){
 const range=req.headers.get('range')
 if(!range)return full
 const m=/^bytes=(\d*)-(\d*)$/i.exec(range.trim())
 if(!m||!m[1]&&!m[2])return full
 return full.arrayBuffer().then(buf=>{
  const n=buf.byteLength
  const first=m[1]?Number(m[1]):Math.max(0,n-Number(m[2]))
  const last=m[1]&&m[2]?Math.min(n-1,Number(m[2])):n-1
  if(first>last||first>=n)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n}})
  const headers=new Headers({'Content-Type':full.headers.get('Content-Type')||'audio/mpeg','Content-Range':'bytes '+first+'-'+last+'/'+n,'Content-Length':String(last-first+1),'Accept-Ranges':'bytes'})
  return new Response(buf.slice(first,last+1),{status:206,statusText:'Partial Content',headers})
 })
}
self.addEventListener('fetch',e=>{
 const r=e.request
 if(r.method!=='GET'||!r.url.startsWith(ROOT))return
 let path=r.url.slice(ROOT.length).split(/[?#]/)[0]
 if(path==='index.html')path=''
 if(path!==''&&!ASSETS.includes(path))return
 e.respondWith((async()=>{
  try{
   const local=await caches.match(ROOT+path,{cacheName:KEY})
   if(local)return path.endsWith('.mp3')?part(local,r):local
  }catch{}
  const res=await fetch(r)
  if(path&&res.status===200)try{const cache=await caches.open(KEY);await save(cache,path,res.clone())}catch{}
  return res
 })())
})