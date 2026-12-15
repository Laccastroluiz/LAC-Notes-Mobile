'use strict';
// LAC Notes: avisos locais, sem serviço externo em segundo plano.
(() => {
  const key = 'lac-notes-notified-v1';
  let checking = false;
  const memorySent = new Set();
  const eligible = (r, t) => r.status === 'active' && !r.done && Number.isFinite(r.reminder) && r.reminder <= t;
  const signature = r => `${r.id}:${r.reminder}`;
  // Aviso visual independente da permissão de notificações do sistema.
  const dismissed = new Set();
  let panel = null, displayed = '', nextTimer;
  const dueRecords = (rows,t) => rows.filter(r=>eligible(r,t)).sort((a,b)=>a.reminder-b.reminder||a.id.localeCompare(b.id));
  function clearPanel(){if(panel){panel.remove();panel=null;}displayed='';}
  function showDue(){
    if(!db)return;
    const due=dueRecords(records,Date.now());
    const live=new Set(due.map(signature));
    for(const sig of dismissed)if(!live.has(sig))dismissed.delete(sig);
    const pending=due.filter(r=>!dismissed.has(signature(r)));
    if(!pending.length){clearPanel();return;}
    if(document.hidden||busy||draft||document.querySelector('dialog[open]')){if(panel)panel.hidden=true;return;}
    const r=pending[0],sig=signature(r),state=sig+':'+r.version+':'+pending.length;
    if(panel&&displayed===state){panel.hidden=false;return;}
    clearPanel();
    panel=el('section',undefined,'due-popup');panel.setAttribute('role','region');panel.setAttribute('aria-label','Lembrete vencido');
    const top=el('div',undefined,'due-popup-top');top.append(el('strong','🔔 LAC Notes — Lembrete'),el('span',pending.length>1?'1 de '+pending.length:'Agora','due-popup-count'));
    const date=el('p','Prazo: '+fmt(r.reminder),'due-popup-date');
    const text=el('p',messageText(r)||'Mensagem com anexo.','due-popup-body');text.setAttribute('tabindex','0');
    const actions=el('div',undefined,'due-popup-actions');
    const current=()=>records.find(x=>signature(x)===sig&&eligible(x,Date.now()));
    const finish=btn('✓ Resolver',async()=>{const row=current();if(!row||busy)return;await change(row,{done:true});showDue();});finish.className='primary';
    actions.append(finish,btn('◷ Postergar',()=>{const row=current();if(row&&!busy){openSnooze(row);showDue();}}),btn('Abrir anotação',()=>{const row=current();if(row&&!busy){edit(row);showDue();}}),btn('Dispensar aviso',()=>{dismissed.add(sig);clearPanel();showDue();}));
    panel.append(top,text,date,actions,el('p','Dispensar não conclui a pendência.','due-popup-hint'));
    const liveLabel=el('span','Lembrete vencido: '+messagePreview(r,100),'sr');liveLabel.setAttribute('role','alert');panel.append(liveLabel);
    document.body.append(panel);displayed=state;
  }
  function tick(){
    clearTimeout(nextTimer);showDue();void check();
    // Acorda no vencimento mais próximo; revisa a interface a cada segundo se há aviso vencido.
    const t=Date.now(),future=records.filter(r=>r.status==='active'&&!r.done&&Number.isFinite(r.reminder)&&r.reminder>t).map(r=>r.reminder);
    const overdue=records.some(r=>eligible(r,t));
    const delay=Math.max(25,Math.min(overdue?1000:15000,...future.map(v=>v-t)));
    nextTimer=setTimeout(tick,delay);
  }
  const supported = () => 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;
  async function registration() {
    const reg = await navigator.serviceWorker.getRegistration(location.href);
    if (!reg || !reg.active) throw Error('App ainda não está pronto. Reabra após a instalação.');
    return reg;
  }
  const previewKey='lac-notes-notification-preview-v1';
  function previewAllowed(){try{return localStorage.getItem(previewKey)==='1';}catch{return false;}}
  function savePreview(value){try{localStorage.setItem(previewKey,value?'1':'0');}catch{}}
  function choosePreview(){const value=confirm('Exibir um trecho de até 180 caracteres da mensagem nas notificações, inclusive na tela bloqueada? OK: exibir. Cancelar: manter privado.');savePreview(value);return value;}
  function notificationBody(r){return previewAllowed()?messagePreview(r,180):'Você tem um lembrete vencido. Toque para abrir a anotação.';}
  async function notify(reg, title, body, tag, noteId=null) {
    await reg.showNotification(title, {body, tag, icon:'./icon-192.png', renotify:false, data:{noteId}});
  }
  function readSent() {
    try { const data = JSON.parse(localStorage.getItem(key) || '[]'); return new Set([...memorySent, ...(Array.isArray(data) ? data.filter(v => typeof v === 'string') : [])]); }
    catch { return new Set(memorySent); }
  }
  async function check() {
    if (checking || !supported() || Notification.permission !== 'granted' || !db || busy) return;
    if (!records.some(r=>eligible(r,Date.now())&&!readSent().has(signature(r)))) return;
    checking = true;
    try {
      const run = async () => {
        const reg = await registration(), sent = readSent(), t = Date.now();
        if (!records.some(r => eligible(r,t) && !sent.has(signature(r)))) return;
        const live = (await all()).filter(r => r.status === 'active' && !r.done && Number.isFinite(r.reminder));
        const keep = new Set(live.map(signature));
        for (const s of sent) if (!keep.has(s)) sent.delete(s);
        for (const r of live.filter(r => eligible(r,t) && !sent.has(signature(r))).slice(0,5)) {
          const tag = 'lac-note-' + signature(r);
          await notify(reg,'LAC Notes — Lembrete',notificationBody(r),tag,r.id);
          sent.add(signature(r));
          memorySent.add(signature(r));
          for (const s of memorySent) if (!keep.has(s)) memorySent.delete(s);
          try { localStorage.setItem(key, JSON.stringify([...sent])); } catch { /* manter deduplicação nesta sessão */ }
        }
      };
      if (navigator.locks?.request) await navigator.locks.request('lac-notes-notifications', {ifAvailable:true}, lock => lock ? run() : undefined);
      else await run();
    } catch { /* Não marcar como enviado se a API falhar. */ }
    finally { checking = false; }
  }
  async function enable() {
    if (!supported()) { toast('Notificações indisponíveis neste navegador. No iPhone, instale na tela inicial.'); return; }
    try {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { toast('Permissão não concedida. Revise as notificações nas configurações do aparelho.'); return; }
      const preview=choosePreview();await notify(await registration(),'LAC Notes — Teste',preview?'Exemplo: acompanhar a entrega do material amanhã.':'Notificação de teste. Conteúdo privado.','lac-notes-test');
      toast('Notificação de teste solicitada. Confira a barra de notificações.');
    } catch (e) { toast(e.message || 'Não foi possível testar a notificação.'); }
  }
  const utc = t => new Date(t).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  function calendar() {
    if (!draft || busy) return;
    const r = readDraft(), saved = records.find(x => x.id === r.id);
    if (!saved || saved.reminder !== r.reminder || messageText(saved) !== r.body || !eligible({...saved,reminder:0},Date.now())) { toast('Salve a anotação ativa com o lembrete e reabra para enviar ao calendário.'); return; }
    if (!Number.isFinite(r.reminder) || r.reminder <= Date.now() || r.reminder > 253402300199000) { toast('Selecione uma data e hora futura válida.'); return; }
    const include = confirm('Abrir o Google Agenda? OK inclui um resumo de até 100 caracteres da mensagem; Cancelar usa apenas “Lembrete LAC Notes”. Os anexos e o texto completo não são enviados.');
    const url = new URL('https://calendar.google.com/calendar/render');
    url.search = new URLSearchParams({action:'TEMPLATE',text:include ? messagePreview(r,100) : 'Lembrete LAC Notes',dates:utc(r.reminder)+'/'+utc(r.reminder+600000)});
    window.open(url.href,'_blank','noopener,noreferrer');
    toast('No Google Agenda, defina a notificação no horário do evento e toque em Salvar.');
  }
  // Web Push: assinatura individual por navegador e conta.
  let pushBusy=false;
  const pushSupported=()=>supported()&&'PushManager' in window;
  const pushStatus=el('p','Ative em cada computador ou celular. Na tela bloqueada, o conteúdo fica oculto por padrão.','muted');
  pushStatus.setAttribute('role','status');
  function setPushStatus(text){pushStatus.textContent=text;}
  const keyBytes=key=>Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4)),c=>c.charCodeAt(0));
  async function enablePush(){
    if(pushBusy)return;
    if(!pushSupported()){setPushStatus('Web Push indisponível. No iPhone/iPad, instale o app na tela inicial (iOS/iPadOS 16.4+).');return;}
    if(!session()){setPushStatus('Entre na sua conta e sincronize antes de ativar o Web Push.');return;}
    if(!navigator.onLine){setPushStatus('Conecte-se à internet para ativar.');return;}
    pushBusy=true;
    try{
      const permission=await Notification.requestPermission();
      if(permission!=='granted')throw Error('Autorize as notificações nas configurações do aparelho.');
      const token=await tokenCloud();
      const cfg=(await api('/rest/v1/lac_push_config?id=eq.1&select=public_key',{token}))?.[0];
      if(!cfg?.public_key)throw Error('Serviço de envio ainda não ativado no servidor.');
      const reg=await registration();
      const key=keyBytes(cfg.public_key);
      let sub=await reg.pushManager.getSubscription();
      if(sub?.options?.applicationServerKey){
        const current=new Uint8Array(sub.options.applicationServerKey);
        if(current.length!==key.length||current.some((v,i)=>v!==key[i]))throw Error('Assinatura antiga. Desative e ative novamente.');
      }
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      const data=sub.toJSON(),preview=choosePreview();
      if(!data.endpoint||!data.keys?.p256dh||!data.keys?.auth)throw Error('Assinatura incompleta.');
      await api('/rest/v1/lac_push_devices?on_conflict=endpoint',{method:'POST',token,body:{endpoint:data.endpoint,p256dh:data.keys.p256dh,auth_key:data.keys.auth,preview},prefer:'resolution=merge-duplicates,return=minimal'});
      setPushStatus('Dispositivo registrado. '+(preview?'Prévia da mensagem ativada. ':'Prévia privada. ')+'Teste com um lembrete sincronizado e o app fechado.');
    }catch(e){setPushStatus(e.message||'Não foi possível ativar o Web Push.');}
    finally{pushBusy=false;}
  }
  async function disablePush(){
    if(!pushSupported())return;
    const reg=await navigator.serviceWorker.getRegistration(location.href);
    const sub=await reg?.pushManager?.getSubscription();
    if(!sub)return;
    const endpoint=sub.endpoint;
    await sub.unsubscribe();
    if(session()&&navigator.onLine){
      try{await api('/rest/v1/lac_push_devices?endpoint=eq.'+encodeURIComponent(endpoint),{method:'DELETE',token:await tokenCloud(),prefer:'return=minimal'});}catch{ /* assinatura local revogada; servidor remove endpoint expirado */ }
    }
  }
  window.lacDisablePush=disablePush;
  async function disablePushFromSettings(){
    if(pushBusy)return;
    pushBusy=true;
    try{await disablePush();setPushStatus('Notificações em segundo plano desativadas neste dispositivo.');}
    catch(e){setPushStatus('Não foi possível desativar: '+e.message);}
    finally{pushBusy=false;}
  }
  $('settings-status').before(btn('Ativar notificações com app fechado',enablePush),btn('Desativar notificações com app fechado',disablePushFromSettings),pushStatus);
  $('settings-status').before(btn('Ativar e testar notificações com prévia',enable));
  $('reminder').parentElement.after(btn('Agendar aviso no Google Agenda',calendar));
  window.addEventListener('lac-records-refreshed',tick);
  window.addEventListener('focus',tick);
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('online',tick);
  tick();
})();
