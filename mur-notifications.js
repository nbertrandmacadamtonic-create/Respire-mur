/* M.U.R. V20.6 — Points des statistiques ET historique récent aux couleurs des réponses
 * Fenêtre NeuroFlex graphique + alternance des 4 thèmes à chaque rappel.
 * Base : V20.2, rappels multiples synchronisés et statistiques inchangés.
 * Toutes les heures sont communes aux appareils connectés au même compte.
 * Chaque appareil garde son abonnement Push et ses permissions propres.
 * Ce fichier conserve les questions « Ici & Maintenant », les réponses rapides
 * et le système d'inscription admin indépendant.
 * Prérequis : migration SQL V20 + Edge Function NeuroFlex V20.
 */
(() => {
  'use strict';
  const VAPID_PUBLIC_KEY = 'BJsM0BizcjKsez64-pAqRBUy0ICoG89yxpZvDVMCMlHOhEjL369IMz5WmJfE4lMlg1TuMycBiReQJSlwd039fuI';
  const SW = './mur-push-sw.js?v=373';
  const LOCAL_Q = 'mur-daily-pending';
  const LOCAL_TIMES = 'mur-daily-times-v20';
  const labels = ['Énergie', 'Respiration', 'Mental', 'Corps'];
  const options = [
    ['Très bas','Bas','Stable','Élevé','Très élevé'],
    ['Très lente','Lente','Stable','Courte','Très courte'],
    ['Éteint','Ralenti','Clair','Chargé','Saturé'],
    ['Lourd','Relâché','Disponible','Tendu','Crispé']
  ];
  const $ = id => document.getElementById(id);
  const client = () => window.MURCloud?.client;
  const currentUser = () => window.MURCloud?.getUser?.();
  const dateLocal = () => {const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  function dayNumber(day){
    const [y,m,d] = day.split('-').map(Number);
    return Math.floor(Date.UTC(y,m-1,d)/86400000);
  }
  function dailyIndex(day = dateLocal()) {
    return ((dayNumber(day)%4)+4)%4;
  }
  // Même séquence que mur-daily-push V20.4 : chaque créneau suit le précédent,
  // y compris lors du passage au lendemain, si le programme reste inchangé.
  function scheduledQuestion(day, minute, times = activeReminderTimes){
    const slots=normalizeTimes(times);
    const idx=slots.indexOf(minute);
    if(idx<0 || !slots.length)return dailyIndex(day);
    const sequence=dayNumber(day)*slots.length+idx;
    return ((sequence%4)+4)%4;
  }
  const LAST_MANUAL_Q='mur-neuroflex-next-manual-v204:';
  function nextManualQuestion(){
    const key=LAST_MANUAL_Q+(currentUser()?.id||'guest');
    let q=dailyIndex();
    try{
      const previous=localStorage.getItem(key);
      const raw=previous===null?NaN:Number(previous);
      if(Number.isInteger(raw)&&raw>=0&&raw<4)q=raw;
      localStorage.setItem(key,String((q+1)%4));
    }catch(_){}
    return q;
  }
  function isPushSupported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window) && isSecureContext;
  }
  function isInstalledIOS() {
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    return !ios || standalone;
  }
  function base64UrlToUint8(base64) {
    const pad='='.repeat((4-base64.length%4)%4);
    const raw=atob((base64+pad).replace(/-/g,'+').replace(/_/g,'/'));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  }
  function notice(msg,error=false){const el=$('mur-daily-status');if(el){el.textContent=msg;el.style.color=error?'#ffc5c5':'#c5f5e5';}}
  function normalizeTimes(value){
    return [...new Set((Array.isArray(value)?value:[]).map(Number)
      .filter(v=>Number.isInteger(v)&&v>=0&&v<1440&&v%15===0))].sort((a,b)=>a-b);
  }
  function initialTimes(){
    try{const saved=normalizeTimes(JSON.parse(localStorage.getItem(LOCAL_TIMES)||'null'));if(saved.length)return saved;}catch(e){}
    const oldStored=localStorage.getItem('mur-daily-hour');
    const old=oldStored===null ? NaN : Number(oldStored);
    return [Number.isInteger(old)&&old>=0&&old<24?old*60:9*60];
  }
  function timeLabel(minutes){return `${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;}
  let selectedTimes=initialTimes();
  // Les horaires actifs restent ceux réellement enregistrés, même lors d'une édition non sauvegardée.
  let activeReminderTimes=[...selectedTimes];
  let activeScheduleVersion='local';
  let devicePushSubscribed=false;
  const FOREGROUND_STORE='mur-neuroflex-foreground-slots-v203:';
  const seenForegroundSlots=new Set();
  let scheduleDirty=false; // Protège les modifications non encore enregistrées.
  function persistTimes(){localStorage.setItem(LOCAL_TIMES,JSON.stringify(selectedTimes));}
  function renderTimes(){
    const list=$('mur-daily-list'),count=$('mur-daily-count');
    if(!list)return;
    list.replaceChildren();
    selectedTimes.forEach(t=>{
      const item=document.createElement('li');
      item.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;background:#15364a;border:1px solid #b0d7e244;border-radius:11px';
      const text=document.createElement('span');text.textContent=timeLabel(t);text.style.fontWeight='700';
      const remove=document.createElement('button');remove.type='button';remove.textContent='Supprimer';remove.setAttribute('aria-label','Supprimer le rappel de '+timeLabel(t));
      remove.style.cssText='border:1px solid #c0d5df66;background:#263f50;color:#fff;padding:7px 10px;border-radius:9px';
      remove.addEventListener('click',()=>{
        if(selectedTimes.length<=1){notice('Conservez au moins un créneau. Pour tout arrêter, utilisez « Désactiver sur cet appareil ».',true);return;}
        selectedTimes=selectedTimes.filter(x=>x!==t);scheduleDirty=true;renderTimes();notice('Liste modifiée. Appuyez sur « Enregistrer mes rappels ».');
      });
      item.append(text,remove);list.appendChild(item);
    });
    if(count)count.textContent=`${selectedTimes.length} rappel${selectedTimes.length>1?'s':''} par jour sur vos appareils`;
  }
  async function currentSubscription(){
    const reg=await navigator.serviceWorker.getRegistration('./');
    return reg?.pushManager?.getSubscription();
  }
  // Lire le programme le plus récent du compte, pas seulement celui du terminal.
  // Le tri par schedule_version assure que les anciens créneaux individuels
  // de V20.1 ne peuvent pas écraser une programmation plus récente.
  async function fetchAccountSchedule(){
    const user=currentUser(),c=client();
    if(!user||!c)return null;
    const {data,error}=await c.from('mur_push_subscriptions')
      .select('reminder_minutes,local_hour,schedule_version')
      .eq('user_id',user.id)
      .order('schedule_version',{ascending:false})
      .limit(1).maybeSingle();
    if(error)throw error;
    if(!data)return null;
    const source=(Array.isArray(data.reminder_minutes)&&data.reminder_minutes.length)
      ? data.reminder_minutes : [Number(data.local_hour)*60];
    const times=normalizeTimes(source);
    if(times.length && data.schedule_version)activeScheduleVersion=String(data.schedule_version);
    return times.length?times:null;
  }
  async function saveSubscription(sub,enabled=true){
    const user=currentUser();
    if(!user)throw Error('Connectez-vous pour enregistrer les rappels.');
    if(!client())throw Error('Connexion Supabase indisponible.');
    const data=sub.toJSON();
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
    const times=normalizeTimes(selectedTimes);
    if(!times.length)throw Error('Sélectionnez au moins un créneau.');
    // Nouveau programme commun au compte, avec un jeton de réinitialisation
    // identique pour TOUS les appareils abonnés (la fonction Edge le respecte).
    const schedule_version=new Date().toISOString();
    const fields={
      local_hour:Math.floor(times[0]/60),
      reminder_minutes:times,
      schedule_version
    };
    const record={
      user_id:user.id,endpoint:data.endpoint,p256dh:data.keys?.p256dh,auth:data.keys?.auth,
      timezone:zone,...fields,enabled
    };
    // Garantit qu'un appareil nouvellement activé est bien présent.
    const {error}=await client().from('mur_push_subscriptions')
      .upsert(record,{onConflict:'endpoint'});
    if(error)throw Error('Enregistrement impossible : '+error.message);
    // Propager le même programme aux autres appareils connectés au compte.
    // Les colonnes endpoint/p256dh/auth/enabled/timezone restent inchangées.
    const {data:updated,error:syncError}=await client()
      .from('mur_push_subscriptions').update(fields)
      .eq('user_id',user.id).select('endpoint');
    if(syncError)throw Error('Programme enregistré ici mais synchronisation impossible : '+syncError.message);
    if(!updated?.length)throw Error('Aucun appareil synchronisé : vérifiez les droits de votre compte Supabase.');
    scheduleDirty=false;
    activeReminderTimes=[...times];
    activeScheduleVersion=schedule_version;
    persistTimes();
    localStorage.setItem('mur-daily-hour',String(Math.floor(times[0]/60)));
    return updated.length;
  }
  async function enable(){
    if(!currentUser()){notice('Connectez-vous d’abord à votre compte M.U.R.',true);return;}
    if(!isPushSupported()){notice('Ce navigateur ne prend pas en charge les notifications push.',true);return;}
    if(!isInstalledIOS()){notice('Sur iPhone, ouvrez Safari → Partager → Sur l’écran d’accueil, puis lancez M.U.R. depuis son icône.',true);return;}
    try{
      notice('Activation des notifications…');
      // Une nouvelle installation adopte le programme existant du compte.
      // Si l'utilisateur a modifié les heures localement, son choix prévaut.
      if(!scheduleDirty){
        const remote=await fetchAccountSchedule();
        if(remote){selectedTimes=remote;renderTimes();}
      }
      const perm=await Notification.requestPermission();
      if(perm!=='granted'){notice('Autorisation refusée. Vous pouvez la réactiver dans les réglages du téléphone.',true);return;}
      const registration=await navigator.serviceWorker.register(SW,{scope:'./',updateViaCache:'none'});
      let subscription=await registration.pushManager.getSubscription();
      if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToUint8(VAPID_PUBLIC_KEY)});
      const deviceCount=await saveSubscription(subscription,true);
      notice(`Activé : ${selectedTimes.map(timeLabel).join(', ')}. Programme commun synchronisé sur ${deviceCount} appareil(s).`);
      updateButtons();
    }catch(e){notice(e.message||String(e),true);}
  }
  async function disable(){
    try{
      if(!isPushSupported())return;
      const sub=await currentSubscription();
      if(sub){
        const c=client(),user=currentUser();
        if(user&&c){const {error}=await c.from('mur_push_subscriptions').delete().eq('endpoint',sub.endpoint).eq('user_id',user.id);if(error)throw error;}
        await sub.unsubscribe();
      }
      notice('Notifications désactivées sur cet appareil.');updateButtons();
    }catch(e){notice('Désactivation impossible : '+e.message,true);}
  }
  async function updateButtons(){
    const yes=$('mur-daily-enable'),no=$('mur-daily-disable');if(!yes||!no)return;
    let subscribed=false;
    if(isPushSupported()){
      try{subscribed=Boolean(await currentSubscription());}catch(e){}
    }
    devicePushSubscribed=subscribed;
    yes.hidden=subscribed;no.hidden=!subscribed;
    const save=$('mur-daily-save');if(save)save.disabled=!subscribed;
  }
  async function loadRemoteSchedule(){
    if(!currentUser()||!client()||scheduleDirty)return;
    try{
      const times=await fetchAccountSchedule();
      if(times){
        selectedTimes=times;
        activeReminderTimes=[...times];
        persistTimes();
        localStorage.setItem('mur-daily-hour',String(Math.floor(times[0]/60)));
        renderTimes();
      }
      updateButtons();
    }catch(e){console.warn('[MUR V20.2] Lecture des horaires du compte :',e);}
  }
  function mountSettings(){
    const settings=$('settings');if(!settings||$('mur-daily-settings'))return;
    const card=document.createElement('section');card.id='mur-daily-settings';card.className='card';
    card.style.cssText='padding:17px;margin:14px 0;border:1px solid #8bcde055;border-radius:18px;background:#0a2031;color:#eef8ff';
    card.innerHTML=`<h2 style="margin:0 0 8px">Rappels NeuroFlex</h2>
      <p style="font-size:13px;line-height:1.5">Programmez un ou plusieurs rappels « Ici & Maintenant » dans la journée, par tranches de 15 minutes. Les horaires sont synchronisés entre les appareils connectés à votre compte M.U.R. Chaque appareil doit autoriser les notifications pour les recevoir.</p>
      <label for="mur-daily-hour" style="display:block;margin-bottom:8px">Ajouter un horaire</label>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <select id="mur-daily-hour" style="font-size:16px;min-height:44px;background:#102c42;color:#fff;border:1px solid #8fc0d577;border-radius:9px;padding:6px 10px">
          ${Array.from({length:96},(_,i)=>i*15).map(m=>`<option value="${m}">${timeLabel(m)}</option>`).join('')}
        </select>
        <button id="mur-daily-add" type="button" style="padding:10px 14px;border-radius:11px;background:#b7e9f5;color:#082334;border:0;font-weight:700">+ Ajouter</button>
      </div>
      <p id="mur-daily-count" style="font-size:12px;margin:12px 0 7px;color:#bcf0ea"></p>
      <ul id="mur-daily-list" aria-label="Horaires programmés" style="padding:0;margin:0 0 13px;list-style:none;display:grid;gap:7px"></ul>
      <button id="mur-daily-save" type="button" style="padding:12px 15px;border-radius:11px;background:linear-gradient(110deg,#46b4c2,#58d3aa);color:#082334;border:0;font-weight:750">Enregistrer mes rappels</button>
      <p style="font-size:12px;line-height:1.5;color:#c9e4e8;margin:8px 0 0">Chaque enregistrement réinitialise le suivi des envois : même si un rappel a déjà été reçu aujourd’hui, un nouveau créneau à venir peut être envoyé.</p>
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
        <button id="mur-daily-enable" type="button" style="padding:10px 14px;border-radius:11px;background:#ddf8ff;color:#082334;border:0;font-weight:700">Activer les notifications</button>
        <button id="mur-daily-disable" type="button" hidden style="padding:10px 14px;border-radius:11px;background:#263d4b;color:#fff;border:1px solid #ffffff77">Désactiver sur cet appareil</button>
      </div>
      <p id="mur-daily-status" role="status" style="font-size:12px;line-height:1.45"></p>`;
    settings.appendChild(card);
    $('mur-daily-hour').value=String(selectedTimes[0]);
    $('mur-daily-enable').addEventListener('click',enable);
    $('mur-daily-disable').addEventListener('click',disable);
    $('mur-daily-add').addEventListener('click',()=>{
      const value=Number($('mur-daily-hour').value);
      if(selectedTimes.includes(value)){notice('Cet horaire figure déjà dans la liste.');return;}
      selectedTimes=normalizeTimes([...selectedTimes,value]);scheduleDirty=true;renderTimes();
      notice('Horaire ajouté. Appuyez sur « Enregistrer mes rappels ».');
    });
    $('mur-daily-save').addEventListener('click',async()=>{
      if(!currentUser()){notice('Connectez-vous avant d’enregistrer.',true);return;}
      const button=$('mur-daily-save');button.disabled=true;
      try{
        const sub=await currentSubscription();
        if(!sub){notice('Activez d’abord les notifications sur cet appareil.',true);return;}
        const deviceCount=await saveSubscription(sub,true);
        notice(`Programme synchronisé sur ${deviceCount} appareil(s) : ${selectedTimes.map(timeLabel).join(', ')}. Compteurs réinitialisés.`);
      }catch(e){notice(e.message||String(e),true);}
      finally{button.disabled=false;}
    });
    renderTimes();updateButtons();
  }
  // Quand l'application est ouverte, iOS peut ne pas montrer la bannière Push.
  // On affiche donc la même question directement dans l'application à l'heure programmée.
  // Le Push du Service Worker reste chargé des rappels lorsque l'app est en arrière-plan.
  function parisClock(){
    const parts=new Intl.DateTimeFormat('en-GB',{
      timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'
    }).formatToParts(new Date());
    const p=Object.fromEntries(parts.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
    return {day:`${p.year}-${p.month}-${p.day}`,minute:Number(p.hour)*60+Number(p.minute)};
  }
  function scheduledSlotKey(clock){
    return `${clock.day}|${clock.minute}|${activeScheduleVersion}`;
  }
  function markScheduledSlot(clock){
    const key=scheduledSlotKey(clock);
    if(seenForegroundSlots.has(key))return false;
    const user=currentUser();
    const storageKey=FOREGROUND_STORE+(user?.id||'guest');
    try{
      const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
      const records=Array.isArray(stored)?stored:[];
      if(records.includes(key)){seenForegroundSlots.add(key);return false;}
      localStorage.setItem(storageKey,JSON.stringify([...records.slice(-95),key]));
    }catch(e){console.warn('[MUR V20.3] Mémorisation du créneau :',e);}
    seenForegroundSlots.add(key);
    return true;
  }
  function checkForegroundReminder(){
    if($('mur-daily-question'))return;
    if(document.hidden || !currentUser() || !devicePushSubscribed || $('mur-daily-question'))return;
    const clock=parisClock();
    if(!activeReminderTimes.includes(clock.minute))return;
    if(!markScheduledSlot(clock))return;
    hideIntroductionForNotification();
    showQuestion(scheduledQuestion(clock.day,clock.minute));
  }
  function startForegroundReminders(){
    // Contrôle léger, actif uniquement lorsque M.U.R. est visible à l'écran.
    window.setInterval(checkForegroundReminder,10_000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkForegroundReminder();});
    window.setTimeout(checkForegroundReminder,1_500);
  }
  function hideIntroductionForNotification(){
    const panel=$('presentation');
    if(panel){
      // Appeler le vrai gestionnaire de Commencer : il invalide les callbacks vidéo.
      const start=$('murCommencer');
      if(!panel.classList.contains('hide') && getComputedStyle(panel).display!=='none'){
        if(start)start.click();else window.enterApp?.();
      }
      panel.querySelectorAll('video').forEach(v=>{try{v.pause();}catch(e){}});
      panel.classList.add('hide');
      panel.style.setProperty('display','none','important');
      if(typeof window.openPresentation==='function' && !window.openPresentation.__murDailyWrapped){
        const original=window.openPresentation;
        const wrapped=(...args)=>{panel.style.removeProperty('display');panel.style.display='flex';return original(...args);};
        wrapped.__murDailyWrapped=true;window.openPresentation=wrapped;
      }
    }
  }
  // Habillage isolé de la fenêtre : aucune modification aux styles de l'accueil.
  function ensureQuestionStyles(){
    if($('mur-nf-visual-v204'))return;
    const st=document.createElement('style');st.id='mur-nf-visual-v204';
    st.textContent=`
      #mur-daily-question{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;box-sizing:border-box;z-index:2147483500;display:grid;
        place-items:center;padding:14px;background:rgba(3,11,23,.89);backdrop-filter:blur(9px);
        -webkit-backdrop-filter:blur(9px);color:#fff}
      #mur-daily-question::backdrop{background:transparent;}
      #mur-daily-question .mur-nf-card{--mur-nf-accent:#71c8e8;position:relative;overflow-y:auto;
        overflow-x:hidden;width:min(100%,415px);max-height:94dvh;padding:17px 19px 15px;
        border-radius:25px;border:1px solid #91c6d45a;
        background:radial-gradient(ellipse at 50% -12%,color-mix(in srgb,var(--mur-nf-accent) 16%,#16364b),transparent 65%),
        linear-gradient(155deg,#17384b 0%,#0b2235 56%,#071624 100%);
        box-shadow:0 25px 85px #000b, inset 0 1px #ffffff18;font-family:system-ui,-apple-system,sans-serif}
      #mur-daily-question .mur-nf-card:focus{outline:none}
      #mur-daily-question .mur-nf-card::before{content:'';position:absolute;inset:0 0 auto;
        height:2px;background:linear-gradient(90deg,transparent,var(--mur-nf-accent),transparent)}
      #mur-daily-question .mur-nf-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #mur-daily-question .mur-nf-kicker{font-size:9px;letter-spacing:.18em;font-weight:850;color:#b5e2ef}
      #mur-daily-question .mur-nf-pill{border:1px solid #ffffff32;border-radius:100px;
        background:#ffffff09;padding:5px 9px;color:#bdd8e4;font-size:9px;letter-spacing:.05em}
      #mur-daily-question .mur-nf-orbit{height:102px;display:grid;place-items:center;position:relative;margin:5px auto 0}
      #mur-daily-question .mur-nf-orbit::before{content:'';position:absolute;width:114px;height:114px;
        border-radius:50%;border:1px solid #ffffff20;box-shadow:0 0 0 10px #ffffff04,0 0 0 22px #ffffff04}
      #mur-daily-question .mur-nf-orbit::after{content:'';position:absolute;width:126px;height:50px;
        border:1px solid color-mix(in srgb,var(--mur-nf-accent) 50%,transparent);border-radius:50%;
        transform:rotate(-22deg);pointer-events:none}
      #mur-daily-question .mur-nf-orb{width:84px;height:84px;border-radius:50%;position:relative;z-index:1;
        display:grid;place-items:center;
        background:radial-gradient(circle at 33% 27%,#ffffff64 0%,transparent 18%),
          radial-gradient(circle at 32% 25%,color-mix(in srgb,var(--mur-nf-accent) 83%,white) 0%,
          color-mix(in srgb,var(--mur-nf-accent) 55%,#204c6a) 40%,#102c40 80%);
        box-shadow:inset -11px -13px 24px #00162690,inset 5px 4px 17px #ffffff38,
          0 0 27px color-mix(in srgb,var(--mur-nf-accent) 33%,transparent);}
      #mur-daily-question .mur-nf-orb svg{width:38px;height:38px;fill:none;stroke:#fff;
        stroke-width:2;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 1px 4px #0006)}
      #mur-daily-question .mur-nf-topic{text-align:center;font-size:23px;font-weight:800;
        letter-spacing:-.025em;line-height:1.16;margin:5px 0 5px;color:#f6fbff}
      #mur-daily-question .mur-nf-prompt{text-align:center;font-size:13px;line-height:1.42;
        color:#d2e3eb;margin:0 auto 12px;max-width:310px}
      #mur-daily-question .mur-nf-spectrum{display:flex;gap:5px;margin:0 0 7px;align-items:center;height:6px}
      #mur-daily-question .mur-nf-spectrum span{flex:1;height:5px;border-radius:99px;background:var(--mur-nf-level)}
      #mur-daily-question .mur-nf-hint{font-size:10px;letter-spacing:.07em;color:#a9c6d3;
        margin:0 0 8px;text-align:left;font-weight:700}
      #mur-daily-question .mur-nf-answers{display:grid;gap:6px}
      #mur-daily-question .mur-nf-choice{display:flex;align-items:center;gap:12px;width:100%;
        min-height:44px;text-align:left;padding:7px 10px 7px 8px;border-radius:12px;
        color:#f5fcff;background:#ffffff0e;border:1px solid #a5d6e63b;
        font-size:13px;font-weight:650;cursor:pointer;transition:background .12s,border-color .12s}
      #mur-daily-question .mur-nf-choice:active,#mur-daily-question .mur-nf-choice:focus-visible{
        background:#ffffff26;border-color:var(--mur-nf-level);outline:2px solid var(--mur-nf-level);outline-offset:1px}
      #mur-daily-question .mur-nf-choice:disabled{opacity:.6;cursor:default}
      #mur-daily-question .mur-nf-choice-line{width:4px;align-self:stretch;max-height:31px;min-height:24px;
        border-radius:8px;background:var(--mur-nf-level);box-shadow:0 0 12px var(--mur-nf-level)}
      #mur-daily-question .mur-nf-choice-number{display:grid;place-items:center;width:23px;height:23px;
        border-radius:50%;border:1px solid var(--mur-nf-level);font-size:11px;
        font-weight:800;color:var(--mur-nf-level);background:#ffffff08;flex-shrink:0}
      #mur-daily-question .mur-nf-choice-label{flex:1}
      #mur-daily-question .mur-nf-choice-chevron{font-size:18px;color:#b6d2df;font-weight:400}
      #mur-daily-question .mur-nf-bottom{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-top:9px}
      #mur-daily-question .mur-nf-later{padding:7px 10px;background:transparent;border:1px solid #ffffff32;
        color:#c8dce8;border-radius:10px;font-size:12px;min-height:36px}
      #mur-daily-question .mur-nf-info{font-size:10px;color:#a7c9d7;text-align:right;line-height:1.35}
      #mur-daily-question #mur-daily-answer-status{font-size:11px;color:#bddded;line-height:1.35;margin:6px 0 0}
      @media(max-height:670px){#mur-daily-question .mur-nf-orbit{height:82px}
        #mur-daily-question .mur-nf-orb{width:70px;height:70px}
        #mur-daily-question .mur-nf-orbit::before{width:96px;height:96px}
        #mur-daily-question .mur-nf-orbit::after{width:107px}
        #mur-daily-question .mur-nf-topic{font-size:21px}}
      @media(prefers-reduced-motion:reduce){#mur-daily-question .mur-nf-choice{transition:none}}
    `;
    document.head.appendChild(st);
  }
  const questionPrompts=[
    'Quel est votre niveau d’énergie en ce moment ?',
    'Comment ressentez-vous votre respiration, ici et maintenant ?',
    'Comment décririez-vous votre activité mentale ?',
    'Quelles sensations percevez-vous dans votre corps ?'
  ];
  const questionAccents=['#f5b76c','#6dc8ed','#a0d7af','#ec8b88'];
  const levelColors=['#73b7ee','#64c4da','#70cba8','#f2bd75','#ef8684'];

  // Même palette dans « Historique récent » que dans la question et le graphique.
  // Fonctionne aussi pour les anciennes réponses enregistrées sans couleur.
  function historyNeuroflexColor(item){
    if(!item || item.type!=='daily')return null;
    const q=labels.findIndex(label=>item.title==='NeuroFlex · '+label);
    if(q<0)return null;
    const v=options[q].indexOf(String(item.detail||''));
    return v>=0 ? {color:levelColors[v],value:v,label:options[q][v]} : null;
  }
  function applyRecentHistoryColors(){
    let historyItems;
    try{historyItems=JSON.parse(localStorage.getItem('murHistory')||'[]');}
    catch(_){return;}
    if(!Array.isArray(historyItems))return;
    let changed=false;
    historyItems.forEach(item=>{
      const match=historyNeuroflexColor(item);
      if(match && item.color!==match.color){item.color=match.color;changed=true;}
    });
    if(changed){
      try{localStorage.setItem('murHistory',JSON.stringify(historyItems));}
      catch(e){console.warn('[MUR] Couleurs de l’historique :',e);}
    }
    const list=$('historyList');
    if(!list)return;
    const rows=list.querySelectorAll('.history-line');
    rows.forEach((row,index)=>{
      const match=historyNeuroflexColor(historyItems[index]);
      if(!match)return;
      const marker=row.querySelector('span:last-child');
      if(!marker)return;
      marker.style.color=match.color;
      marker.textContent='●';
      marker.setAttribute('aria-label',`NeuroFlex : niveau ${match.value+1} sur 5 (${match.label})`);
    });
  }
  function watchRecentHistoryColors(){
    const list=$('historyList');
    if(!list)return;
    if(typeof MutationObserver!=='undefined'){
      const observer=new MutationObserver(applyRecentHistoryColors);
      observer.observe(list,{childList:true});
    }
    applyRecentHistoryColors();
  }

  const questionIcons=[
    '<path d="M24 5 11 23h11l-3 17 15-23H23z"/>',
    '<path d="M5 13c6-6 11 6 17 0s11 6 17 0"/><path d="M5 24c6-6 11 6 17 0s11 6 17 0"/><path d="M5 35c6-6 11 6 17 0s11 6 17 0"/>',
    '<path d="M13 15a12 12 0 0 1 22 0c6 4 5 12-1 15a10 10 0 0 1-10 8 10 10 0 0 1-10-8c-6-3-7-11-1-15z"/><path d="M19 16c-4 5 3 8 0 13M29 16c4 5-3 8 0 13M24 11v23"/>',
    '<circle cx="24" cy="9" r="5"/><path d="M16 42V27l-7 7M32 42V27l7 7M14 19l10-5 10 5v13H14z"/>'
  ];
  function showQuestion(index){
    const q=Number.isInteger(index)&&index>=0&&index<4?index:nextManualQuestion();
    const now=parisClock();
    if(activeReminderTimes.includes(now.minute))markScheduledSlot(now);
    $('mur-daily-question')?.remove();
    ensureQuestionStyles();
    const veil=document.createElement('dialog');veil.id='mur-daily-question';
    veil.setAttribute('role','dialog');veil.setAttribute('aria-modal','true');
    veil.setAttribute('aria-labelledby','mur-nf-heading');
    const card=document.createElement('div');card.className='mur-nf-card';
    card.style.setProperty('--mur-nf-accent',questionAccents[q]);
    card.tabIndex=-1;
    card.innerHTML=`
      <div class="mur-nf-top"><span class="mur-nf-kicker">M.U.R. · NEUROFLEX</span><span class="mur-nf-pill">ICI & MAINTENANT</span></div>
      <div class="mur-nf-orbit" aria-hidden="true"><div class="mur-nf-orb"><svg viewBox="0 0 48 48">${questionIcons[q]}</svg></div></div>
      <h2 class="mur-nf-topic" id="mur-nf-heading">${labels[q]}</h2>
      <p class="mur-nf-prompt">${questionPrompts[q]}</p>
      <div class="mur-nf-spectrum" aria-hidden="true">${levelColors.map(c=>`<span style="--mur-nf-level:${c}"></span>`).join('')}</div>
      <p class="mur-nf-hint">CHOISISSEZ LE RESSENTI LE PLUS PROCHE</p>
      <div id="mur-daily-options" class="mur-nf-answers" role="group" aria-label="Réponses pour ${labels[q]}"></div>
      <p id="mur-daily-answer-status" role="status" aria-live="polite"></p>
      <div class="mur-nf-bottom"><button id="mur-daily-later" class="mur-nf-later" type="button">Plus tard</button>
      <span class="mur-nf-info">Votre réponse alimente<br>votre suivi personnel</span></div>`;
    veil.appendChild(card);document.body.append(veil);
    if(typeof veil.showModal==='function'){try{veil.showModal();}catch(e){veil.setAttribute('open','');}}else veil.setAttribute('open','');
    veil.addEventListener('cancel',e=>{e.preventDefault();finishDailyRequest();veil.remove();});
    const wrap=$('mur-daily-options');
    for(let value=0;value<5;value++){
      const b=document.createElement('button');b.type='button';b.className='mur-nf-choice';
      b.style.setProperty('--mur-nf-level',levelColors[value]);
      const line=document.createElement('span');line.className='mur-nf-choice-line';line.setAttribute('aria-hidden','true');
      const n=document.createElement('span');n.className='mur-nf-choice-number';n.textContent=String(value+1);n.setAttribute('aria-hidden','true');
      const label=document.createElement('span');label.className='mur-nf-choice-label';label.textContent=options[q][value];
      const arrow=document.createElement('span');arrow.className='mur-nf-choice-chevron';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
      b.append(line,n,label,arrow);
      b.addEventListener('click',()=>submit(q,value));wrap.appendChild(b);
    }
    $('mur-daily-later').addEventListener('click',()=>{finishDailyRequest();veil.remove();});
    try{card.focus({preventScroll:true});}catch(e){}
  }
  // V20.1 — Journal détaillé. Chaque réponse est un événement indépendant.
  // La table historique mur_daily_answers (une ligne par jour) est conservée
  // pour la compatibilité, mais n'est PLUS utilisée comme source statistique.
  const EVENTS_KEY = 'mur-daily-answer-events-v201';
  const EVENT_LIMIT = 400;
  let activeStatsQuestion = null;
  let cloudStatsLoading = false;
  const eventStoreKey = () => EVENTS_KEY + ':' + (currentUser()?.id || 'guest');
  function cleanEvent(raw){
    const q=Number(raw?.question_index??raw?.question);
    const v=Number(raw?.answer_value??raw?.value);
    const timestamp=Number(raw?.timestamp) || Date.parse(raw?.answered_at||'');
    if(!Number.isInteger(q)||q<0||q>3||!Number.isInteger(v)||v<0||v>4||!Number.isFinite(timestamp))return null;
    return {
      id:String(raw?.id||`${timestamp}-${q}-${v}`),question:q,value:v,timestamp,
      day:String(raw?.local_day||raw?.day||new Date(timestamp).toLocaleDateString('en-CA')).slice(0,10)
    };
  }
  function getEvents(){
    try{return (JSON.parse(localStorage.getItem(eventStoreKey())||'[]')||[])
      .map(cleanEvent).filter(Boolean).sort((a,b)=>b.timestamp-a.timestamp).slice(0,EVENT_LIMIT);}
    catch(_){return [];}
  }
  function mergeEvents(incoming){
    const list=new Map();
    for(const raw of [...incoming,...getEvents()]){
      const event=cleanEvent(raw);if(event&&!list.has(event.id))list.set(event.id,event);
    }
    const items=[...list.values()].sort((a,b)=>b.timestamp-a.timestamp).slice(0,EVENT_LIMIT);
    localStorage.setItem(eventStoreKey(),JSON.stringify(items));return items;
  }
  async function loadCloudEvents(){
    if(cloudStatsLoading||!currentUser()||!client())return;
    const uid=currentUser().id;cloudStatsLoading=true;
    try{
      const {data,error}=await client().from('mur_daily_answer_events')
        .select('id,question_index,answer_value,local_day,answered_at')
        .eq('user_id',uid).order('answered_at',{ascending:false}).limit(EVENT_LIMIT);
      if(error)throw error;
      if(currentUser()?.id!==uid)return;
      mergeEvents((data||[]).map(row=>({...row,timestamp:Date.parse(row.answered_at)})));
      renderDailyStats();
    }catch(error){console.warn('[MUR V20.1] Historique quotidien :',error.message||error);}
    finally{cloudStatsLoading=false;}
  }
  function ensureDailyStatsPanel(){
    const page=$('stats');if(!page)return null;
    let panel=$('mur-daily-stats-v201');if(panel)return panel;
    const style=document.createElement('style');style.id='mur-daily-stats-style-v201';
    style.textContent=`
      #stats #mur-daily-stats-v201{padding:16px!important;margin-bottom:9px!important;border:1px solid #82cdd855!important;border-radius:19px!important;background:linear-gradient(145deg,#173950,#0a1c2d)!important;color:#f5fbff}
      #mur-daily-stats-v201 .mur-daily-tabs{display:flex;flex-wrap:wrap;gap:7px;margin:12px 0}
      #mur-daily-stats-v201 .mur-daily-tab{border:1px solid #a4d7e359;background:#16394f;color:#d9edf8;border-radius:999px;padding:8px 11px;font-size:12px;font-weight:600;min-height:35px}
      #mur-daily-stats-v201 .mur-daily-tab[aria-pressed="true"]{background:linear-gradient(110deg,#48b7c5,#5bcfac);border-color:transparent;color:#062433}
      #mur-daily-stats-v201 .mur-daily-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:11px}
      #mur-daily-stats-v201 .mur-daily-metric{border:1px solid #ffffff25;border-radius:12px;background:#ffffff0c;padding:10px 8px;min-width:0}
      #mur-daily-stats-v201 .mur-daily-metric small{font-size:10px;color:#acd1df;display:block;line-height:1.3}
      #mur-daily-stats-v201 .mur-daily-metric strong{font-size:17px;display:block;margin-top:5px;overflow-wrap:anywhere}
      #mur-daily-stats-v201 .mur-daily-graph{margin-top:12px;padding:10px;border-radius:12px;background:#061929;border:1px solid #ffffff20}
      #mur-daily-stats-v201 .mur-daily-graph svg{display:block;width:100%;height:116px}
      @media(max-width:365px){#mur-daily-stats-v201 .mur-daily-metrics{gap:4px}#mur-daily-stats-v201 .mur-daily-metric{padding:8px 5px}#mur-daily-stats-v201 .mur-daily-metric strong{font-size:14px}}
    `;
    document.head.appendChild(style);
    panel=document.createElement('section');panel.className='card';panel.id='mur-daily-stats-v201';
    panel.innerHTML=`
      <div style="font-size:11px;letter-spacing:.12em;color:#79d7c2;font-weight:800">NEUROFLEX · SUIVI DES RAPPELS</div>
      <h3 id="mur-daily-stats-heading" style="font-size:20px;margin:7px 0 2px;color:#fff">Ma réponse du moment</h3>
      <p id="mur-daily-stats-last" style="font-size:13px;color:#d4e6ee;margin-top:6px;line-height:1.5"></p>
      <div class="mur-daily-tabs" role="group" aria-label="Choisir le thème NeuroFlex"></div>
      <div class="mur-daily-metrics">
        <div class="mur-daily-metric"><small>Dernière réponse</small><strong id="mur-daily-stat-value">—</strong></div>
        <div class="mur-daily-metric"><small>Évolution précédente</small><strong id="mur-daily-stat-change">—</strong></div>
        <div class="mur-daily-metric"><small>Réponses aujourd’hui</small><strong id="mur-daily-stat-count">0</strong></div>
      </div>
      <div class="mur-daily-graph"><div style="color:#c5e0ed;font-size:11px">Dernières réponses · échelle descriptive de 1 à 5</div>
        <div id="mur-daily-stats-graph" aria-label="Évolution des réponses"></div></div>
      <p id="mur-daily-stats-note" style="margin-top:8px;font-size:10px;color:#a7c5d2;line-height:1.4">Ces positions décrivent vos réponses personnelles ; ce ne sont pas des mesures physiologiques ni un diagnostic.</p>`;
    const anchor=page.querySelector('.stats-title-card');
    if(anchor)anchor.insertAdjacentElement('afterend',panel);else page.prepend(panel);
    const tabs=panel.querySelector('.mur-daily-tabs');
    labels.forEach((label,q)=>{
      const b=document.createElement('button');b.type='button';b.className='mur-daily-tab';
      b.textContent=label;b.dataset.question=String(q);
      b.addEventListener('click',()=>{activeStatsQuestion=q;renderDailyStats();});tabs.appendChild(b);
    });
    return panel;
  }
  function makeDailyChart(events){
    const wrap=$('mur-daily-stats-graph');if(!wrap)return;
    wrap.replaceChildren();
    if(!events.length){const p=document.createElement('p');p.style.cssText='font-size:12px;color:#b9d5df;margin:14px 0';p.textContent='Aucune réponse enregistrée pour ce thème.';wrap.append(p);return;}
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 116');
    svg.setAttribute('role','img');svg.setAttribute('aria-label',`Évolution de ${events.length} réponses sur cinq niveaux`);
    for(let v=0;v<5;v++){
      const y=14+(4-v)*21;
      const grid=document.createElementNS(ns,'line');
      Object.entries({x1:18,x2:306,y1:y,y2:y,stroke:'#ffffff1b','stroke-width':1}).forEach(([k,x])=>grid.setAttribute(k,x));svg.appendChild(grid);
    }
    const list=events.slice(0,12).reverse();
    const x=i=>list.length===1?160:18+288*i/(list.length-1);
    const y=v=>14+(4-v)*21;
    if(list.length>1){
      const path=document.createElementNS(ns,'polyline');
      path.setAttribute('points',list.map((e,i)=>`${x(i)},${y(e.value)}`).join(' '));
      path.setAttribute('fill','none');path.setAttribute('stroke','#61d6c2');
      path.setAttribute('stroke-width','3');path.setAttribute('stroke-linecap','round');
      path.setAttribute('stroke-linejoin','round');svg.appendChild(path);
    }
    list.forEach((e,i)=>{
      const circle=document.createElementNS(ns,'circle');
      circle.setAttribute('cx',x(i));circle.setAttribute('cy',y(e.value));
      circle.setAttribute('r',i===list.length-1?'5':'3.5');
      // La couleur du point reprend exactement le niveau de réponse (1 à 5).
      // Un ancien point garde sa propre couleur, même si le niveau récent a changé.
      const level=Number(e.value);
      const pointColor=Number.isInteger(level) && level>=0 && level<levelColors.length
        ? levelColors[level] : '#d8e9f1';
      circle.setAttribute('fill',pointColor);
      if(i===list.length-1){
        circle.setAttribute('stroke','#ffffff');
        circle.setAttribute('stroke-width','1.5');
      }
      svg.appendChild(circle);
    });
    wrap.appendChild(svg);
    const note=document.createElement('div');note.style.cssText='font-size:10px;color:#a8cbd6;text-align:right';
    note.textContent=`${list.length} dernière${list.length>1?'s':''} réponse${list.length>1?'s':''}`;wrap.append(note);
  }
  function renderDailyStats(){
    const panel=ensureDailyStatsPanel();if(!panel)return;
    const all=getEvents();
    const q=activeStatsQuestion??all[0]?.question??0;
    const events=all.filter(e=>e.question===q);
    const latest=events[0],previous=events[1];
    panel.querySelectorAll('.mur-daily-tab').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.question)===q)));
    $('mur-daily-stats-heading').textContent=labels[q]+' · ma réponse du moment';
    $('mur-daily-stats-last').textContent=latest
      ? `Réponse validée : « ${options[q][latest.value]} » · ${new Date(latest.timestamp).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}`
      : 'Aucune mesure pour ce thème. Répondez à un rappel pour commencer.';
    $('mur-daily-stat-value').textContent=latest?`${latest.value+1} / 5`:'—';
    const delta=latest&&previous?latest.value-previous.value:null;
    $('mur-daily-stat-change').textContent=delta===null?'1er relevé':delta===0?'Stable':`${delta>0?'+':''}${delta} cran${Math.abs(delta)>1?'s':''}`;
    $('mur-daily-stat-count').textContent=String(events.filter(e=>e.day===dateLocal()).length);
    makeDailyChart(events);
  }
  async function submit(question,value){
    const status=$('mur-daily-answer-status'),user=currentUser(),day=dateLocal();
    const timestamp=Date.now();
    let saved={id:`local-${timestamp}-${question}`,day,question,value,timestamp};
    const buttons=$('mur-daily-options')?.querySelectorAll('button')||[];
    buttons.forEach(b=>b.disabled=true);
    if(user&&client()){
      // Chaque validation INSERT une nouvelle ligne (jamais d'upsert journalier).
      const {data,error}=await client().from('mur_daily_answer_events')
        .insert({user_id:user.id,local_day:day,question_index:question,answer_value:value})
        .select('id,local_day,question_index,answer_value,answered_at').single();
      if(error){
        buttons.forEach(b=>b.disabled=false);
        if(status)status.textContent='Réponse non sauvegardée : '+error.message+' (migration V20.1 à installer).';
        return;
      }
      saved={...saved,id:data.id,timestamp:Date.parse(data.answered_at)||timestamp};
      // Compatibilité : l'ancienne table fournit uniquement la dernière réponse du jour.
      const legacy=await client().from('mur_daily_answers').upsert(
        {user_id:user.id,local_day:day,question_index:question,answer_value:value},
        {onConflict:'user_id,local_day'});
      if(legacy.error)console.warn('[MUR V20.1] Ancien résumé journalier :',legacy.error.message);
    }
    // En mode découverte, sauvegarde locale explicite seulement.
    mergeEvents([saved]);
    // Chaque action apparaît dans l'historique général, même plusieurs fois par jour.
    if(typeof window.addHistory==='function'){
      window.addHistory({type:'daily',title:'NeuroFlex · '+labels[question],
        detail:options[question][value],color:levelColors[value],minutes:0});
    }
    activeStatsQuestion=question;
    localStorage.removeItem(LOCAL_Q);
    if(status)status.textContent='Réponse enregistrée. Ouverture des statistiques…';
    // Afficher la statistique spécifique, y compris si les tests complets
    // n'ont pas encore débloqué l'onglet Statistiques général.
    finishDailyRequest();
    $('mur-daily-question')?.remove();
    if(typeof window.switchPageDirect==='function')window.switchPageDirect('stats');
    else if(typeof window.showPage==='function')window.showPage('stats');
    if(typeof window.renderStats==='function')window.renderStats();
    renderDailyStats();
    window.dispatchEvent(new CustomEvent('mur:daily-answer-saved',{detail:{question}}));
    window.scrollTo(0,0);
    // Synchroniser les autres sessions sans remplacer la réponse locale récente.
    loadCloudEvents();
  }
  // V20.8 — réception durable en complément du message du service worker.
  const INBOX_CACHE='mur-daily-click-v208';
  const inboxKey=()=>new URL('./__mur_daily_click_v208__',new URL(SW,document.baseURI)).href;
  const REQUEST_KEY='mur-daily-click-pending-v373';
  let pendingRequest=null, activeRequest=null, busy=false;
  const completed=new Set(), ports=new Map();
  function validRequest(r){
    return r && typeof r.id==='string' && Number.isInteger(Number(r.question)) && Number(r.question)>=0 && Number(r.question)<4 && Number.isFinite(r.createdAt) && Date.now()-r.createdAt<600000;
  }
  function remember(r){
    if(!validRequest(r)||completed.has(r.id))return;
    if(pendingRequest && pendingRequest.id!==r.id && pendingRequest.createdAt>r.createdAt)return;
    pendingRequest=r;
    try{sessionStorage.setItem(REQUEST_KEY,JSON.stringify(r));}catch(e){}
  }
  async function clearClick(r){
    if(!r||!('caches' in window))return;
    try{const c=await caches.open(INBOX_CACHE),res=await c.match(inboxKey());
      if(res && (await res.json()).id===r.id)await c.delete(inboxKey());
    }catch(e){}
  }
  function finishDailyRequest(){
    const r=activeRequest;if(!r)return;
    completed.add(r.id);activeRequest=null;
    if(pendingRequest?.id===r.id){pendingRequest=null;try{sessionStorage.removeItem(REQUEST_KEY);}catch(e){}}
    clearClick(r);
    const url=new URL(location.href);
    if(url.searchParams.has('mur_daily') && (!url.searchParams.has('mur_click')||url.searchParams.get('mur_click')===r.id)){
      ['mur_daily','mur_q','mur_click'].forEach(k=>url.searchParams.delete(k));
      try{history.replaceState(history.state,'',url.href);}catch(e){}
    }
  }
  function visibleQuestion(r){
    const d=$('mur-daily-question');
    if(!d||!d.hasAttribute('open')||d.querySelector('#mur-nf-heading')?.textContent!==labels[Number(r.question)]||document.hidden)return false;
    const style=getComputedStyle(d),rect=d.getBoundingClientRect();
    return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0;
  }
  async function resumeDaily(){
    if(busy||document.hidden||!document.body||document.readyState==='loading')return;
    busy=true;
    try{
      const params=new URLSearchParams(location.search);
      if(!pendingRequest){try{remember(JSON.parse(sessionStorage.getItem(REQUEST_KEY)||'null'));}catch(e){}}
      if('caches' in window){
        try{const c=await caches.open(INBOX_CACHE),res=await c.match(inboxKey());if(res)remember(await res.json());}catch(e){}
      }
      if(params.has('mur_daily')){
        const raw=params.get('mur_q'),q=raw===null?dailyIndex():Number(raw);
        const id=params.get('mur_click');
        if(id && pendingRequest?.id!==id && !completed.has(id))remember({id,question:q,createdAt:Number(id.split('-')[0])||Date.now()});
        if(!id&&!pendingRequest)remember({id:'legacy-'+Date.now(),question:q,createdAt:Date.now()});
      }
      const r=pendingRequest;if(!validRequest(r)||completed.has(r.id)||document.hidden)return;
      if(activeRequest?.id!==r.id||!visibleQuestion(r)){
        // Ne pas remplacer un questionnaire déjà en cours de validation.
        if($('mur-daily-options')?.querySelector('button:disabled'))return;
        hideIntroductionForNotification();
        showQuestion(Number(r.question));
        activeRequest=r;
      }
      await new Promise(resolve=>setTimeout(resolve,120));
      if(visibleQuestion(r)&&activeRequest?.id===r.id){
        const port=ports.get(r.id);
        if(port){try{port.postMessage({type:'MUR_DAILY_OPEN_ACK',id:r.id,question:Number(r.question)});}catch(e){}ports.delete(r.id);}
      }
    }catch(e){console.warn('[MUR V373] Ouverture question',e);}finally{busy=false;}
  }
  if('serviceWorker' in navigator){
    navigator.serviceWorker.addEventListener('message',event=>{
      if(event.data?.type!=='MUR_DAILY_OPEN'||!validRequest(event.data))return;
      if(event.ports?.[0])ports.set(event.data.id,event.ports[0]);
      remember(event.data);resumeDaily();
    });
  }
  async function boot(){
    // Installer les reprises avant tout montage UI ou appel réseau.
    document.addEventListener('visibilitychange',resumeDaily);
    window.addEventListener('focus',resumeDaily);
    window.addEventListener('pageshow',resumeDaily);
    window.addEventListener('resume',resumeDaily);
    window.setInterval(resumeDaily,1000);
    setTimeout(resumeDaily,450);
    try{watchRecentHistoryColors();mountSettings();ensureDailyStatsPanel();renderDailyStats();}catch(e){console.warn('[MUR] Initialisation visuelle',e);}
    setTimeout(loadCloudEvents,850);
    // Lire les horaires communs au compte dès que la session est chargée.
    setTimeout(loadRemoteSchedule, 600);
    startForegroundReminders();
    // Au retour depuis un autre appareil, afficher le programme le plus récent.
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadRemoteSchedule();});
    window.addEventListener('pageshow',loadRemoteSchedule);
    window.addEventListener('focus',loadRemoteSchedule);
    window.MURCloud?.client?.auth?.onAuthStateChange?.(() => {
      setTimeout(loadRemoteSchedule, 100);
      setTimeout(()=>{renderDailyStats();loadCloudEvents();}, 250);
    });
    if('serviceWorker' in navigator){
      try{
        const registration = await navigator.serviceWorker.register(SW,{scope:'./',updateViaCache:'none'});
        await registration.update();

      }catch(e){console.warn('[MUR Push] Enregistrement impossible',e);}
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
  window.MURDaily={showToday:()=>showQuestion(nextManualQuestion()),questionIndex:dailyIndex,refreshStats:renderDailyStats};
})();
