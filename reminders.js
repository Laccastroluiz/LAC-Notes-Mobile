'use strict';
// LAC Notes: avisos locais, sem serviço externo em segundo plano.
(() => {
  const key = 'lac-notes-notified-v1';
  let checking = false;
  const memorySent = new Set();
  const eligible = (r, t) => r.status === 'active' && !r.done && Number.isFinite(r.reminder) && r.reminder <= t;
  const signature = r => `${r.id}:${r.reminder}`;
  const supported = () => 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;
  async function registration() {
    const reg = await navigator.serviceWorker.getRegistration(location.href);
    if (!reg || !reg.active) throw Error('App ainda não está pronto. Reabra após a instalação.');
    return reg;
  }
  async function notify(reg, title, body, tag) {
    await reg.showNotification(title, {body, tag, icon:'./icon-192.png', renotify:false});
  }
  function readSent() {
    try { const data = JSON.parse(localStorage.getItem(key) || '[]'); return new Set([...memorySent, ...(Array.isArray(data) ? data.filter(v => typeof v === 'string') : [])]); }
    catch { return new Set(memorySent); }
  }
  async function check() {
    if (checking || !supported() || Notification.permission !== 'granted' || !db || busy) return;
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
          await notify(reg,'LAC Notes — Lembrete', 'Há uma anotação ou tarefa para revisar. Abra a Agenda.',tag);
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
      await notify(await registration(),'LAC Notes — Teste','Notificação de teste. Alertas locais dependem do aplicativo em execução.','lac-notes-test');
      toast('Notificação de teste solicitada. Confira a barra de notificações.');
    } catch (e) { toast(e.message || 'Não foi possível testar a notificação.'); }
  }
  const utc = t => new Date(t).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  function calendar() {
    if (!draft || busy) return;
    const r = readDraft(), saved = records.find(x => x.id === r.id);
    if (!saved || saved.reminder !== r.reminder || saved.title !== r.title || !eligible({...saved,reminder:0},Date.now())) { toast('Salve a anotação ativa com o lembrete e reabra para enviar ao calendário.'); return; }
    if (!Number.isFinite(r.reminder) || r.reminder <= Date.now() || r.reminder > 253402300199000) { toast('Selecione uma data e hora futura válida.'); return; }
    const include = confirm('Abrir o Google Agenda? OK inclui o título da anotação; Cancelar usa apenas “Lembrete LAC Notes”. O texto e anexos não são enviados.');
    const url = new URL('https://calendar.google.com/calendar/render');
    url.search = new URLSearchParams({action:'TEMPLATE',text:include ? r.title || 'Lembrete LAC Notes' : 'Lembrete LAC Notes',dates:utc(r.reminder)+'/'+utc(r.reminder+600000)});
    window.open(url.href,'_blank','noopener,noreferrer');
    toast('No Google Agenda, defina a notificação no horário do evento e toque em Salvar.');
  }
  $('settings-status').before(btn('Ativar e testar notificações',enable));
  $('reminder').parentElement.after(btn('Agendar aviso no Google Agenda',calendar));
  setInterval(check,15000);
  window.addEventListener('focus',()=>setTimeout(check,1000));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(check,1000);});
})();
