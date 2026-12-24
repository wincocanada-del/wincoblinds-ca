// One short-lived, in-memory window for each of the two default list pages.
// This never supplies identity, authorization, prices, order actions or edit data.
function createNavigationReads(now = Date.now) {
  let client, account, epoch = 0, pendingOrder, hover;
  const pages = new Map();
  function clear() {
    epoch++;
    pages.clear();
    pendingOrder = undefined;
    clearTimeout(hover);
  }
  function activate(next, user) {
    if (account !== user || client !== next) clear();
    client = next;
    account = user;
  }
  function matches(db, id) {
    return db === client && !!id && account?.id === id;
  }
  function valid(data, kind) {
    return data?.page === 1 && data.page_size === 30 && Array.isArray(data.rows) &&
      data.rows.length <= 30 && Array.isArray(data.accounts) &&
      Number.isInteger(data.total) && data.total >= data.rows.length &&
      data.rows.every(row => row?.id && (kind !== 'order' || row.list_summary?.valid === true)) &&
      new Set(data.rows.map(row => row.id)).size === data.rows.length;
  }
  function query(db, kind, args, signal) {
    const req = db.rpc(kind === 'quote' ? 'winco_quote_list_page' : 'winco_order_list_page', args);
    return signal ? req.abortSignal(signal) : req;
  }
  function fetchPage(db, kind, args, slot) {
    const version = epoch;
    const task = Promise.resolve().then(() => {
      if (version !== epoch) throw new Error('Page changed. Please retry.');
      return query(db,kind,args);
    }).then(result => {
      if (version === epoch && pages.get(kind) === slot) {
        if (!result?.error && valid(result?.data, kind)) {
          slot.data = result.data;
          slot.time = now();
        } else pages.delete(kind);
      }
      return result;
    }).catch(err => {
      if (pages.get(kind) === slot) pages.delete(kind);
      throw err;
    }).finally(() => { slot.pending = null; });
    slot.pending = task;
    return task;
  }
  async function page(db, kind, args, signal, prepare = false) {
    if (signal?.aborted) throw signal.reason || new DOMException('Cancelled','AbortError');
    if (!matches(db,args.p_account_id) || args.p_page !== 1 || args.p_search ||
        args.p_status || args.p_account || (kind === 'quote' && args.p_tab !== 'all')) {
      return query(db,kind,args,signal);
    }
    const version = epoch;
    let slot = pages.get(kind);
    if (!slot) { slot = {}; pages.set(kind,slot); }
    const age = now() - slot.time;
    if (slot.data && age >= 0 && age < 12000) {
      // Keep the currently edited table stable. A revalidated page replaces
      // only the next navigation's snapshot, never an in-progress Note/PO.
      if (age >= 2000 && !slot.pending) fetchPage(db,kind,args,slot).catch(() => {});
      return {data:slot.data,error:null};
    }
    const result = await (slot.pending || fetchPage(db,kind,args,slot));
    if (signal?.aborted) throw signal.reason || new DOMException('Cancelled','AbortError');
    if (version !== epoch && !prepare) {
      if (!matches(db,args.p_account_id)) throw new Error('Account changed. Please reopen this page.');
      return query(db,kind,args,signal);
    }
    return result;
  }
  function preparePage(kind) {
    if (!account?.id || !client) return;
    const args = {p_account_id:account.id,p_page:1,p_search:'',p_status:'',p_account:''};
    if (kind === 'quote') args.p_tab = 'all';
    void page(client,kind,args,undefined,true).catch(() => {});
  }
  function orderRequest(db, user, id) {
    let q = db.from('orders').select('id, order_number, quote_id, placed_by_account_id, partner, client, status, note_po, created_at, updated_at, order_snapshots(snapshot, source)').eq('id',id);
    if (user.role !== 'Admin') q = q.eq('placed_by_account_id',user.id);
    return Promise.resolve(q.single());
  }
  function prepareOrder(id) {
    if (!id || !account || !client || pendingOrder?.id === id) return;
    const entry = {id,started:now(),task:orderRequest(client,account,id)};
    pendingOrder = entry;
    const drop = () => { if (pendingOrder === entry) pendingOrder = undefined; };
    entry.task.then(res => { if (res.error) drop(); },drop);
    setTimeout(drop,1800);
  }
  function order(db,user,id,read) {
    const entry = pendingOrder;
    pendingOrder = undefined;
    if (matches(db,user?.id) && user.role === account.role && entry?.id === id &&
        now() - entry.started < 1800) return entry.task;
    return read();
  }
  function bind(win) {
    const doc = win.document;
    const intent = event => {
      if (!account?.id || doc.visibilityState === 'hidden' || event.isPrimary === false ||
          event.button > 0 || event.ctrlKey || event.metaKey || event.altKey) return;
      const node = event.target?.closest?.('.menu-item,.top-nav-left .nav-item,.topbar-left .nav-item,.main-nav-item,[data-order-open]');
      if (!node || node.matches('.current,:disabled') || node.contains(event.relatedTarget)) return;
      const id = node.closest('.orders-row')?.dataset.orderId;
      const kind = ({Quotes:'quote',Orders:'order'})[node.textContent.trim()];
      if (!id && !kind) return;
      clearTimeout(hover);
      const start = () => id ? prepareOrder(id) : preparePage(kind);
      if (event.type === 'pointerdown') start();
      else if (event.pointerType === 'mouse' && !win.navigator.connection?.saveData)
        hover = setTimeout(() => { if (node.isConnected && node.matches(':hover')) start(); },140);
    };
    const hide = () => { if (doc.visibilityState === 'hidden') clear(); };
    for(const type of ['pointerover','pointerdown']) doc.addEventListener(type,intent,true);
    doc.addEventListener('visibilitychange',hide);
    win.addEventListener('pagehide',clear);
    win.addEventListener('offline',clear);
    return () => {
      for(const type of ['pointerover','pointerdown']) doc.removeEventListener(type,intent,true);
      doc.removeEventListener('visibilitychange',hide);
      win.removeEventListener('pagehide',clear);
      win.removeEventListener('offline',clear);
      activate(undefined,undefined);
    };
  }
  return {activate,clear,bind,page,order};
}
const navigationReads = createNavigationReads();

import{t as e}from"./supabase-vendor-DBNGiJfX.js";var t=new Set([`accounts`,`measure_quotes`,`measure_quote_windows`,`measure_quote_accessories`,`orders`,`order_snapshots`,`quote_mailbox`,`quote_shares`,`clients`,`client_phones`,`client_emails`,`client_addresses`,`fabrics`,`fabric_colors`,`hardware_items`,`hardware_colors`,`control_items`,`resource_documents`,`resource_images`,`resource_image_folders`]),n=new Set([`winco_quote_list_page`,`winco_order_list_page`,`winco_quote_list_summary_page`,`winco_order_list_summary_page`,`winco_list_client_summaries`,`winco_client_history_page`,`winco_client_history`,`winco_load_quote_for_edit`,`winco_load_quote_detail`,`winco_load_quote_revision`,`winco_load_pricing_catalog`,`winco_load_chain_options`,`winco_load_products_workspace`,`winco_measure_catalog_versions`,`winco_client_shipping_supported`,`winco_quote_labels_supported`,`winco_quote_account_action`,`winco_create_quote`,`winco_overwrite_quote`,`winco_change_orders`,`winco_place_quote_revision_order`,`winco_notification_inbox`,`winco_save_client`]);n.add(`winco_load_measure_catalog`);var r=[`App files`,`Session storage`,`Auth verification`,`Account access`,`Account request`,`Auth initial retry`,`Account initial retry`,`Auth verification retry`,`Account verification retry`,`Home ready`,`Products ready`,`Quote edit wait`,`Quote form restore`,`Quote card creation`,`Quote card fields`,`Quote derived refresh`,`Measure setup`,`Quote loading paint`,`Measure init`,`Quote draft capture`,`Quote editor setup`,`Quote ready total`];function i(e){try{let r=new URL(typeof e==`string`?e:e.url).pathname.split(`/`).filter(Boolean);return r[0]===`auth`&&r[1]===`v1`?`Sign-in`:r[0]!==`rest`||r[1]!==`v1`?null:r[2]===`rpc`?n.has(r[3])?r[3]:`Other data request`:t.has(r[2])?r[2]:`Other data request`}catch{return null}}function a({storage:e=()=>void 0,now:a=Date.now,release:o=``}={}){let s=`login`,c=new Map,l=new Set,u=e=>({time:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(e?.time)?e.time:``,operation:[...n,...t,...r,`Sign-in`,`Other data request`].includes(e?.operation)?e.operation:`Other data request`,ms:Number.isFinite(e?.ms)?Math.max(0,Math.round(e.ms)):0,status:Number.isInteger(e?.status)&&e.status>=0&&e.status<=599?e.status:0,result:[`ok`,`failed`,`timeout`,`cancelled`].includes(e?.result)?e.result:`failed`}),d=t=>{if(!c.has(t)){let n=[];try{n=JSON.parse(e()?.getItem(`winco-connection-history:`+t)||`[]`)}catch{}c.set(t,(Array.isArray(n)?n:[]).slice(-50).map(u))}return c.get(t)},f=()=>s,p=(t,n)=>{let r=d(t);r.push(u(n)),r.splice(0,Math.max(0,r.length-50));try{e()?.setItem(`winco-connection-history:`+t,JSON.stringify(r))}catch{}t===s&&l.forEach(e=>e())};return{capture:f,record:p,setAccount(e){s=e||`login`,l.forEach(e=>e())},snapshot(){return d(s).map(e=>({...e}))},subscribe(e){return l.add(e),()=>l.delete(e)},report(){return[`Winco connection report`,o?`App: `+o:``,...d(s).map(e=>`${e.time} | ${e.operation} | ${e.ms} ms | HTTP ${e.status} | ${e.result}`)].filter(Boolean).join(`
`)},wrap(e){return async(t,n)=>{let r=i(t);if(!r)return e(t,n);let o=f(),s=a();try{let i=await e(t,n);return p(o,{time:new Date(a()).toISOString(),operation:r,ms:a()-s,status:i.status,result:i.ok?`ok`:`failed`}),i}catch(e){throw p(o,{time:new Date(a()).toISOString(),operation:r,ms:a()-s,status:0,result:e?.name===`TimeoutError`?`timeout`:e?.name===`AbortError`?`cancelled`:`failed`}),e}}}}}var o=a({storage:()=>globalThis.window?.sessionStorage,release:`6cfa4cf2-e74d-4bc9-afa4-47fc116140b3`});function s(e,t=window){let n=`${e}-remember`,r=new Map,i=e=>{try{return t[e]}catch{return null}},a=(e,t)=>{try{return e?.getItem(t)??null}catch{return null}},o=(e,t)=>{try{e?.removeItem(t)}catch{}},s=i(`localStorage`),c=i(`sessionStorage`),l=(a(c,n)??a(s,n))===`true`,u=[e,`${e}-user`,`${e}-code-verifier`];return a(s,n)!==`true`&&u.forEach(e=>o(s,e)),{getRememberMe:()=>l,setRememberMe(e){let t=!!e,i=t?s:c;try{if(!i)throw Error(`Storage unavailable`);i.setItem(n,String(t))}catch{if(t)throw Error(`Your browser cannot save this login. Uncheck Remember me and try again.`)}u.forEach(e=>{o(s,e),o(c,e)}),r.clear(),l=t,t||o(s,n);try{c?.setItem(n,String(t))}catch{}},getItem(e){return a(l?s:c,e)??r.get(e)??null},setItem(e,t){let n=l?s:c;try{if(!n)throw Error(`Storage unavailable`);n.setItem(e,t),r.delete(e)}catch{if(l)throw Error(`Your browser could not save this login. Uncheck Remember me and try again.`);r.set(e,t)}},removeItem(e){o(s,e),o(c,e),r.delete(e)},clearSession(){u.forEach(e=>{o(s,e),o(c,e)}),r.clear()}}}var c=1e4,l=15e3,u=2e4,d=new Set(`winco_quote_list_page.winco_order_list_page.winco_client_history_page.winco_measure_catalog_versions.winco_managed_accounts.winco_quote_list_summary_page.winco_order_list_summary_page.winco_load_quote_for_edit.winco_load_quote_detail.winco_load_quote_revision.winco_load_pricing_catalog.winco_load_chain_options.winco_load_products_workspace.winco_load_measure_catalog.winco_list_client_summaries.winco_client_history.winco_document_client_status.winco_load_linked_client.winco_client_shipping_supported.winco_quote_labels_supported.winco_next_quote_number.winco_client_match_enabled.winco_find_client_matches.winco_order_account.winco_notification_inbox.winco_share_accounts.winco_quote_copy_history`.split(`.`)),f=e=>{let t=Number(e?.status||0);return t===0||t===408||t===429||t>=500};function p({online:e=!0,waiting:t=!1,restart:n=!1}={}){return e?n?`Your sign-in session could not finish starting. Reload sign-in to reconnect.`:t?`The server is taking too long to respond. Check your connection, then retry.`:`Could not connect to the server. Check your connection, then retry.`:`You're offline. Check your internet connection, then retry.`}function m({initial:e,restart:t,watcher:n,reload:r}){return e&&t?(n?.invalidate(),r(),!0):n?.refresh({force:!0})}function h(e,t=!0){return e?.message?.startsWith(`Your browser`)?e.message:!t||f(e)?p({online:t}):e?.code===`invalid_credentials`?`Invalid Login ID or password.`:`Login could not be confirmed. Please try again.`}function g(e,{fetcher:t=(...e)=>fetch(...e),timeoutMs:n=l,readTimeoutMs:r=u}={}){let i=e.replace(/\/$/,``)+`/auth/v1/`,a=e.replace(/\/$/,``)+`/rest/v1/`;return async(e,o={})=>{let s=typeof e==`string`?e:e?.url||String(e),c=s.startsWith(i),l=String(o.method||e?.method||`GET`).toUpperCase(),u=s.startsWith(a+`rpc/`)?s.slice((a+`rpc/`).length).split(`?`)[0]:``,f=s.startsWith(a)&&(u?d.has(u):l===`GET`||l===`HEAD`);if(!c&&!f){if(!s.startsWith(a))return t(e,o);navigationReads.clear();try{return await t(e,o)}finally{navigationReads.clear()}}let p=new AbortController,m=o.signal||e?.signal,h=()=>p.abort(m.reason);m?.aborted?h():m?.addEventListener(`abort`,h,{once:!0});let g=setTimeout(()=>p.abort(new DOMException(c?`Auth request timed out`:`Data request timed out. Please retry.`,`TimeoutError`)),c?n:r);try{let n=await t(e,{...o,signal:p.signal});return (n.status===401||n.status===403)&&navigationReads.clear(),n.body&&await n.clone().arrayBuffer(),n}finally{clearTimeout(g),m?.removeEventListener(`abort`,h)}}}var _=`id, account_name, username, role, dealer_level, discount_level, status`,v=new WeakMap,y=(e,t)=>v.set(e,t),b=new WeakMap,x=(e,t)=>b.set(e,t),S=new WeakMap,C=(e,t,n)=>S.set(e,{reader:t,readTabSession:n});function w(e,t){return!e||!t?e===t:_.split(`, `).every(n=>e[n]===t[n])}const [T,E,D,O]=((y,x,C,T,u,m,b,e)=>{async function O(e,{signal:t,onTiming:n=()=>{},initial:r=!1,verification:i=!1,onSession:a=()=>{}}={}){let o=Date.now(),s=await T.get(e)?.reader(),{data:c,error:l}=s?{data:{session:s},error:null}:await e.auth.getSession();if(n(`Session storage`,Date.now()-o),l)throw l;if(!c.session)return null;if((r||i)&&t?.aborted)throw t.reason||new DOMException(`Verification cancelled`,`AbortError`);a(c.session.access_token);let u=r||i?C.get(e)?.(c.session.access_token,{signal:t,onTiming:n,initial:r}):null,d=!1;try{let r=x.get(e)?.(c.session.access_token,{onTiming:n,isCancelled:()=>!!u&&(d||t?.aborted)})||e,i=async e=>{let i=Date.now(),a=e.slice(0,-12).replace(/[\\%_*]/g,`\\$&`),o=r.from(`accounts`).select(y).ilike(`username`,a).eq(`status`,`Active`);u&&o.retry&&(o=o.retry(!1)),t&&(o=o.abortSignal(t));let s=await o.maybeSingle();return n(`Account access`,Date.now()-i),s.error&&Number.isInteger(s.status)?{...s,error:Object.assign(Error(s.error.message),s.error,{status:s.status})}:s},a=c.session.user?.email,o=typeof a==`string`&&a.endsWith(`@winco.local`)?i(a).catch(e=>({data:null,error:e})):null,s=Date.now(),{data:l,error:f}=await e.auth.getUser(c.session.access_token);if(n(`Auth verification`,Date.now()-s),f)throw f;let p=l.user?.email;if(!p?.endsWith(`@winco.local`))return null;let{data:m,error:h}=await(o&&a===p?o:i(p));if(h)throw h;return m}finally{d=!0,u?.()}}function k(e,t,{onConnection:n=()=>{},timeoutMs:r=u,pollWhen:i}={}){let a=0,o=!1,s,c,l,d=!1,f=!0,p,h,g=new Set,_=e=>({account:e.account,isCurrent:()=>!o&&a===e.revision&&h===e}),v=()=>new DOMException(`Sign-in verification was cancelled. Please try again.`,`AbortError`),y=(e,t,n,r)=>{h={token:e.token,revision:t,account:n,error:r};for(let n of g)g.delete(n),n.revision!==t||n.token!==e.token?n.reject(v()):r?n.reject(r):n.resolve(_(h))},x=setTimeout(()=>{o||n({phase:`unavailable`,waiting:!0})},r),S=()=>{o||(c=setTimeout(S,b),i()&&D())},C=(e,r,a,o,s)=>{if(clearTimeout(x),clearTimeout(c),e&&i){let e=Math.max(0,Date.now()-s);c=setTimeout(S,Math.max(0,b-e))}n({phase:`available`}),o?t(e,r,a,o):t(e,r,a)},w=()=>{a+=1,clearTimeout(s),s=null,p=void 0,h=void 0;for(let e of g)e.reject(v());g.clear(),clearTimeout(x),l&&=(clearTimeout(l.deadline),l.controller.abort(),null),d=!1},E=t=>{if(o||l||s)return!1;let i=a;return h=void 0,p=t,s=setTimeout(async()=>{if(s=null,o||a!==i)return;let t={controller:new AbortController,token:p,initial:f};p=void 0,f=!1,l=t;let c=Date.now();n({phase:`checking`}),t.deadline=setTimeout(()=>{let e=new DOMException(`Sign-in verification timed out. Please retry.`,`TimeoutError`);t.controller.abort(e),!o&&a===i&&(y(t,i,null,e),n({phase:`unavailable`,waiting:!0}))},r);try{let n=[],r=await O(e,{signal:t.controller.signal,initial:t.initial,verification:!0,onSession:e=>{t.token=e},onTiming:(e,t)=>n.push({operation:e,ms:t})});if(t.controller.signal.aborted)throw t.controller.signal.reason||v();!o&&a===i&&(y(t,i,r,null),C(r,null,void 0,n,c))}catch(e){!o&&a===i&&(y(t,i,null,e),m(e)?n({phase:`unavailable`,waiting:t.controller.signal.aborted,restart:e?.isAcquireTimeout===!0}):C(null,e))}finally{clearTimeout(t.deadline),l===t&&(l=null),!o&&a===i&&d&&(d=!1,E())}},0),!0},D=({force:e=!1}={})=>l?((e||l.controller.signal.aborted)&&(d=!0),!1):E(),k=t=>{let n=l?!l.controller.signal.aborted&&l.token:s?p:h?.account?.status===`Active`&&h.token;if(typeof n!=`string`||!n||typeof t!=`string`||!t||t===n)return!1;try{let t=T.get(e)?.readTabSession?.();if(typeof t!=`string`)return!1;let r=JSON.parse(t);return r?.access_token===n&&typeof r.refresh_token==`string`&&r.refresh_token.length>0&&Number.isFinite(r.expires_at)&&r.expires_at*1e3-Date.now()>9e4}catch{return!1}},{data:{subscription:A}}=e.auth.onAuthStateChange((e,t)=>{if(o)return;if(e===`SIGNED_OUT`){w(),C(null,null,e);return}if(![`INITIAL_SESSION`,`SIGNED_IN`,`USER_UPDATED`].includes(e))return;let n=t?.access_token;e===`SIGNED_IN`&&k(n)||e!==`USER_UPDATED`&&typeof n==`string`&&n&&(l?.token===n||s&&p===n)||(w(),s=null,E(n))});return T.has(e)&&E(),{invalidate(){clearTimeout(c),w()},confirmSignIn(e){let t=a;return o||!e?Promise.reject(v()):h?.revision===t&&h.token===e?h.error?Promise.reject(h.error):Promise.resolve(_(h)):l?.token!==e&&!(s&&p===e)?Promise.reject(v()):new Promise((n,r)=>g.add({token:e,revision:t,resolve:n,reject:r}))},refresh:D,unsubscribe(){o=!0,clearTimeout(c),w(),A.unsubscribe()}}}function A(t,n,r,i,{onTiming:a=()=>{},isCancelled:o}={}){if(typeof i!=`string`||!i)throw Object.assign(Error(`Please log in again.`),{status:401});return e(t,n,{accessToken:async()=>i,global:{fetch:async(e,t)=>{if(o?.())throw new DOMException(`Verification cancelled`,`AbortError`);let n=Date.now();try{return await r(e,t)}finally{a(`Account request`,Date.now()-n)}}}})}function j(e,t,{delayMs:n=6e3,document:r=globalThis.document}={}){let i=e.replace(/\/$/,``),a=new Set([`/auth/v1/user`,`/rest/v1/accounts`]),o,s=e=>e?.reason||new DOMException(`Verification cancelled`,`AbortError`);return{begin(e,{signal:t,onTiming:n=()=>{},initial:r=!0}={}){if(typeof e!=`string`||!e||t?.aborted)return()=>{};o?.close();let i={authorization:`Bearer `+e,signal:t,onTiming:n,initial:r,used:new Set,pending:new Set,active:!0};return i.close=()=>{i.active=!1,i.authorization=``;for(let e of i.pending)e();o===i&&(o=void 0)},o=i,i.close},fetch(e,c={}){let l=typeof e==`string`?e:e?.url,u;try{u=new URL(l)}catch{return t(e,c)}let d=String(c.method||e?.method||`GET`).toUpperCase(),f=o;if(!f?.active||d!==`GET`||u.origin!==new URL(i).origin||!l.startsWith(i+`/`)||!a.has(u.pathname)||f.used.has(u.pathname)||new Headers(c.headers||e?.headers).get(`authorization`)!==f.authorization)return t(e,c);f.used.add(u.pathname);let p=[...new Set([c.signal,e?.signal,f.signal].filter(Boolean))],m=p.find(e=>e.aborted);return m?Promise.reject(s(m)):new Promise((i,a)=>{let o=Date.now(),l=[],d=!1,m,h,g=(e,t,n)=>{d||(d=!0,clearTimeout(m),r?.removeEventListener(`visibilitychange`,b),p.forEach(e=>e.removeEventListener(`abort`,_)),f.pending.delete(_),l.forEach(e=>{e!==n&&e.controller.abort()}),e?a(e):i(t))},_=()=>g(s(p.find(e=>e.aborted)),void 0),v=(e,t,n)=>{if(d)return;e.done=!0;let i=t&&t.name!==`AbortError`&&t.name!==`TimeoutError`;if(l.length===1&&u.pathname===`/rest/v1/accounts`&&(i||[503,520].includes(n?.status))){let e=n?.headers?.get(`Retry-After`),t=e&&(/^\d+$/.test(e)?Number(e)*1e3:Date.parse(e)-Date.now());clearTimeout(m),r?.removeEventListener(`visibilitychange`,b),m=setTimeout(b,Math.min(2147483647,Math.max(900,t||0)));return}if((t||[408,429].includes(n?.status)||n?.status>=500)&&l.length>1){if(h||={error:t,response:n,attempt:e},l.some(e=>!e.done))return;g(h.error,h.response,h.attempt)}else g(t,n,e)},y=()=>{let n=new AbortController,r={controller:n,done:!1};l.push(r),Promise.resolve().then(()=>{if(!d)return t(e,{...c,cache:`no-store`,signal:n.signal})}).then(e=>v(r,null,e),e=>v(r,e,void 0))},b=()=>{if(!(d||!f.active||l.length!==1)){if(!l[0].done&&r?.visibilityState===`hidden`){r.addEventListener(`visibilitychange`,b,{once:!0});return}try{f.onTiming((u.pathname===`/auth/v1/user`?`Auth`:`Account`)+(f.initial?` initial retry`:` verification retry`),Date.now()-o)}catch{}y()}};f.pending.add(_),p.forEach(e=>e.addEventListener(`abort`,_,{once:!0})),y(),m=setTimeout(b,n)})}}}return [O,k,A,j]})(_,v,b,S,c,f,3e4,e);function k(e,t,{now:n=Date.now,marginMs:r=9e4}={}){return async()=>{try{let i=JSON.parse(await e.getItem(t)||`null`);return!i||typeof i.access_token!=`string`||!i.access_token||typeof i.refresh_token!=`string`||!i.refresh_token||!Number.isFinite(i.expires_at)||i.expires_at*1e3-n()<=r?null:i}catch{return null}}}function A(t,n,{storageKey:r,storage:i,fetcher:a,authOptions:o={}}){let s=e(t,n,{global:{fetch:a},auth:{storageKey:r,storage:i,persistSession:!0,...o}}),c=k(i,r),l=e(t,n,{global:{fetch:a},accessToken:async()=>{let e=await c();if(e)return e.access_token;let{data:t,error:n}=await s.auth.getSession();if(n)throw n;return t.session?.access_token||null}}),u=new Map;return{client:new Proxy(l,{get(e,t){if(t===`auth`)return s.auth;let n=Reflect.get(e,t,e);return typeof n==`function`?(u.has(t)||u.set(t,n.bind(e)),u.get(t)):n}}),readStoredSession:c}}var j=`https://stftjvuorfvzhmymhqfw.supabase.co`,M=`sb_publishable_NpIM8l-DY3uTffEDJtchAg_dpXnpzNY`,N=`sb-${new URL(j).hostname.split(`.`)[0]}-auth-token`,P=s(N),F=O(j,o.wrap(g(j))),I=F.fetch,L=A(j,M,{storageKey:N,storage:P,fetcher:I}),R=L.client;C(R,L.readStoredSession,()=>P.getRememberMe()?null:P.getItem(N)),y(R,(e,t)=>D(j,M,I,e,t)),x(R,F.begin);export{navigationReads,p as a,o as c,E as i,R as n,h as o,w as r,m as s,P as t};