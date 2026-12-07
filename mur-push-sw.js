/* M.U.R. V20 — Rappels NeuroFlex multiples et alertes d’inscription V19.4.
 * Deux notifications indépendantes : inscription admin / question NeuroFlex.
 * Même chemin de Service Worker pour éviter de modifier les autres fichiers.
 */
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const adminUrl = () => new URL('admin.html', self.registration.scope).href;
const signupLandingUrl = isTest => new URL('nouvelle-inscription.html'+(isTest?'?test=1':''), self.registration.scope).href;
// V20.8 — boîte de réception persistante, uniquement au clic.
const INBOX_CACHE='mur-daily-click-v208';
const inboxKey=()=>new URL('./__mur_daily_click_v208__',self.registration.scope).href;
async function saveClick(request){
  try { const cache=await caches.open(INBOX_CACHE); await cache.put(inboxKey(),new Response(JSON.stringify(request),{headers:{'Content-Type':'application/json'}})); return true; }
  catch(e){console.warn('[MUR] Inbox indisponible',e);return false;}
}
const dailyUrl = (q,id='') => new URL('./?mur_daily=1&mur_q='+q+(id?'&mur_click='+encodeURIComponent(id):''), self.registration.scope).href;

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch (_) {}

  if (payload.type === 'mur_signup_alert') {
    const isTest = payload.test === true;
    event.waitUntil(self.registration.showNotification(
      isTest ? 'M.U.R. — Test administrateur' : 'M.U.R. — Nouvelle inscription', {
        body: isTest ? 'Test réussi : touchez pour ouvrir les inscriptions.'
          : 'Un nouvel utilisateur vient de rejoindre M.U.R. Appuyez pour consulter les inscriptions.',
        tag: isTest ? 'mur-signup-test' : 'mur-signup-'+String(payload.event_id || Date.now()),
        data: {type:'mur_signup_alert',url:signupLandingUrl(isTest)},
        icon:'./mur-icon-192.png',badge:'./mur-icon-192.png',renotify:true
      }
    ));
    return;
  }

  // Seules les notifications NeuroFlex identifiées (ou V18 sans champ type)
  // sont dirigées vers la question quotidienne.
  if (payload.type && payload.type !== 'mur_neuroflex_daily') {
    console.warn('[MUR] Type push inconnu :',payload.type);
    return;
  }
  const parsed = Number(payload.question);
  const idx = Number.isInteger(parsed) && parsed >= 0 && parsed < 4 ? parsed : 0;
  const labels = ['Énergie','Respiration','Mental','Corps'];
  const day = /^\d{4}-\d{2}-\d{2}$/.test(payload.local_day || '') ? payload.local_day : 'daily';
  const slot = Number(payload.slot_minute);
  const validSlot = Number.isInteger(slot) && slot >= 0 && slot < 1440 && slot % 15 === 0;
  const tag = payload.test === true ? 'mur-neuroflex-test-'+Date.now()
    : 'mur-neuroflex-'+day+'-'+(validSlot ? slot : 'legacy');
  event.waitUntil(self.registration.showNotification('M.U.R. · Ici & Maintenant', {
    body:(payload.test === true ? 'Test NeuroFlex : ' : 'Votre question NeuroFlex : ')+labels[idx],
    tag,renotify:true,
    data:{type:'mur_neuroflex_daily',url:dailyUrl(idx),question:idx},
    icon:'./mur-icon-192.png',badge:'./mur-icon-192.png'
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const notification = event.notification;
  const data = notification.data || {};
  const tag = String(notification.tag || '');
  const title = String(notification.title || '').toLowerCase();

  // Rattrape les notifications d'inscription dont le champ data.type est absent
  // (anciennes versions ou informations de navigation perdues sur iOS).
  const isAdmin = data.type === 'mur_signup_alert'
    || tag.startsWith('mur-signup-')
    || title.includes('nouvelle inscription')
    || title.includes('test administrateur');
  const isTest = tag === 'mur-signup-test'
    || title.includes('test administrateur')
    || (isAdmin && data.test === true);
  const q = Number(data.question);
  const inferred=['énergie','respiration','mental','corps'].findIndex(x=>String(notification.body||'').toLowerCase().includes(x));
  const question = data.question!=null && Number.isInteger(q) && q >= 0 && q < 4 ? q : Math.max(0,inferred);

  // Ne pas ouvrir une URL externe transmise par le contenu d'un push.
  

  event.waitUntil((async () => {
    // Persister avant toute opération de focus, même si iOS ne liste aucune fenêtre.
    const request = isAdmin ? null : {type:'MUR_DAILY_OPEN',question,id:Date.now()+'-'+Math.random().toString(36).slice(2),createdAt:Date.now()};
    const target = isAdmin ? signupLandingUrl(isTest) : dailyUrl(question,request.id);
    if(request)await saveClick(request);
    const pages = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const inScope = pages.filter(page => page.url.startsWith(self.registration.scope));
    const landing = inScope.find(page => new URL(page.url).pathname.endsWith('/nouvelle-inscription.html'));

    // Si M.U.R. est déjà lancé, naviguer d'abord cette fenêtre vers la page
    // demandée. Une ouverture directe d'une nouvelle PWA peut revenir à l'accueil.
    const appPages = inScope.filter(p => {
      const path = new URL(p.url).pathname;
      const base = new URL(self.registration.scope).pathname;
      return path === base || path === base+'index.html';
    }).sort((a,b)=>Number(b.focused)-Number(a.focused) || Number(b.visibilityState==='visible')-Number(a.visibilityState==='visible'));
    if (!isAdmin) {
      if(appPages.length){
        const page=appPages[0];
        // Envoyer AVANT focus : ne pas attendre la reprise de la fenêtre.
        const ack=new Promise(resolve=>{
          if(typeof MessageChannel==='undefined'){try{page.postMessage(request);}catch(e){}resolve(false);return;}
          const channel=new MessageChannel();let done=false;
          const finish=value=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value);};
          const timer=setTimeout(()=>finish(false),4000);
          channel.port1.onmessage=e=>finish(e.data?.type==='MUR_DAILY_OPEN_ACK' && e.data.id===request.id && e.data.question===question);
          try{page.postMessage(request,[channel.port2]);}catch(e){finish(false);}
        });
        // Déclencher focus dans le même tour, sans bloquer la livraison.
        const focus=page.focus().then(()=>true,()=>false);
        if(await ack)return;
        await Promise.race([focus,new Promise(r=>setTimeout(()=>r(false),500))]);
      }
    }
    const ordered = isAdmin ? [landing, ...inScope.filter(p => p !== landing)] : appPages;
    for (const page of ordered) {
      if (!page) continue;
      try {
        const navigated = await page.navigate(target);
        if (!navigated) continue;
        const focused = await navigated.focus();
        if (focused) return;
      } catch (error) {
        console.warn('[MUR Push] Navigation impossible, nouvel essai :',error);
      }
    }

    // Si l'application est fermée, ouvrir directement la destination.
    return self.clients.openWindow(target);
  })());
});
