
const upstream='https://chain.curveyield.org';
const publicPaths=new Set(['/','/style.css','/app.js','/api/config']);
const bridgeCss=`
/* cy-bridge-layout-v8: presentation only; controls retain all canonical DOM IDs. */
body{background:radial-gradient(ellipse at 50% 3%,#153936 0,transparent 55%),#0a1217}
header{padding:9px max(12px,calc((100% - 1120px)/2));gap:8px;flex-wrap:nowrap;min-height:58px}
header strong{font-size:17px}header nav{display:none}header #connect{white-space:nowrap;padding:8px 10px}
main[data-page="bridge"]{width:min(100%,520px);padding:15px 12px 42px;display:flex;flex-direction:column;align-items:stretch;min-width:0}
main[data-page="bridge"]>h1{text-align:left;font-size:clamp(24px,5vw,34px);letter-spacing:-.045em;margin:0 0 3px;line-height:1.12}
main[data-page="bridge"]>.intro{text-align:left;margin:0 0 9px;font-size:13px;line-height:1.35}
.bridge-jumps{display:flex;gap:8px;margin:0 0 8px;border-bottom:1px solid var(--line);overflow:visible}
.bridge-jumps a{display:inline-flex;padding:7px 5px;color:#b9ccce;font-size:13px;line-height:1.2;align-items:center;min-height:34px}
.bridge-jumps a:first-child{color:var(--accent);border-bottom:2px solid var(--accent)}
main[data-page="bridge"] .layout{display:block}
main[data-page="bridge"] .panel{padding:12px 14px;margin:0 0 10px;border-radius:15px;box-shadow:0 12px 25px #0002;min-width:0}
main[data-page="bridge"] .panel>h2{margin:0 0 4px;font-size:17px}
main[data-page="bridge"] .panel p{margin:5px 0;font-size:13px;line-height:1.35}
main[data-page="bridge"] .label{margin:8px 0 4px;font-size:13px;line-height:1.2}
main[data-page="bridge"] input,main[data-page="bridge"] select{min-width:0;min-height:36px;padding:7px 9px}
main[data-page="bridge"] button.full{margin-top:7px;min-height:36px;padding:7px 8px}
main[data-page="bridge"] .notice{margin:5px 0;padding:7px 8px;font-size:12px;line-height:1.35}
#transferPanel{scroll-margin-top:10px}
#transferPanel #amount{font-size:19px;font-variant-numeric:tabular-nums}
#transferPanel #flow{border:0;background:transparent;padding:0;color:#a8bec0;margin:5px 0}
#transferPanel #recipient[readonly]{color:#b6c8c7}
#transferPanel #action{margin-top:3px}
#transferPanel #result:empty{display:none}
#transferPanel #refresh{background:transparent;color:#94b7b2;border-color:transparent;margin-top:1px;font-size:12px}
main[data-page="bridge"]>#health{order:8}
main[data-page="bridge"]>.bridge-secondary{order:7}
main[data-page="bridge"]>.bridge-secondary>summary{padding:8px 0;font-size:13px}
main[data-page="bridge"]>details:not(.bridge-secondary){order:9}
main[data-page="bridge"] .bridge-claim{scroll-margin-top:10px}
main[data-page="bridge"] :is(a,button,input,select,summary):focus-visible{outline:2px solid #71efbd;outline-offset:2px}
#transferPanel{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;column-gap:10px}
#transferPanel>*{min-width:0;grid-column:1/-1}
#transferPanel #flow{order:3}
#transferPanel #refresh{order:4}
#transferPanel #result{order:5}
#transferPanel #action{min-height:42px}
#transferPanel #balance{margin:3px 0 0}
@media(min-width:510px){
 #transferPanel{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)}
 #transferPanel label[for="direction"]{grid-column:1;grid-row:2}
 #transferPanel label[for="asset"]{grid-column:2;grid-row:2}
 #transferPanel #direction{grid-column:1;grid-row:3}
 #transferPanel #asset{grid-column:2;grid-row:3}
}
@media(max-height:540px){
 header{min-height:49px;padding-block:4px}
 header #connect{min-height:38px}
 main[data-page="bridge"]{padding-top:8px}
 main[data-page="bridge"]>.intro{margin-bottom:3px}
 .bridge-jumps{margin-bottom:6px}
 .bridge-jumps a{min-height:29px;padding-block:4px}
}
@media(max-width:380px){header strong{font-size:15px}main[data-page="bridge"]{padding-top:10px}main[data-page="bridge"] .panel{padding:11px}.bridge-jumps{gap:5px}}
`;
function bridgeLayout(rewriter){
  let mainSection=0;
  return rewriter
    .on('link[href="/style.css"]',{element(e){e.setAttribute('href','/style.css?v=8');}})
    .on('main[data-page="bridge"] > h1',{element(e){e.setInnerContent('Bridge');}})
    .on('main[data-page="bridge"] > .intro',{element(e){e.setInnerContent('Move assets between Arbitrum One and CurveYield Chain.');e.after('<nav class="bridge-jumps" aria-label="Bridge sections"><a href="#transferPanel">Transfer</a><a href="#cydxPanel">CYDx withdrawal</a><a href="#bridgeClaim">Claim</a></nav>',{html:true});}})
    .on('main[data-page="bridge"] > .layout > section.panel',{element(e){e.setAttribute('id','transferPanel');}})
    .on('main[data-page="bridge"] > .layout > aside',{element(e){e.before('<details class="bridge-secondary"><summary>Networks and supported assets</summary>',{html:true});e.after('</details>',{html:true});}})
    .on('main[data-page="bridge"] > section.panel',{element(e){if(mainSection++===0)e.setAttribute('id','bridgeClaim');}});
}
const cyDxPanel="<section class=\"panel\" id=\"cydxPanel\"><h2>Bridge CYDx to Arbitrum One</h2><p>Move canonical CurveYield CYDx to the external Arbitrum representation. Approve only the entered amount if needed, initiate the withdrawal, then use the Arbitrum claim panel. The Arbitrum-to-CurveYield return is not enabled here.</p><label for=\"cydxAmount\" class=\"label\">Amount (CYDx)</label><input id=\"cydxAmount\" inputmode=\"decimal\" autocomplete=\"off\" placeholder=\"0.00\"><button id=\"cydxAction\" class=\"primary full\" disabled>Approve / initiate CYDx withdrawal</button><div id=\"cydxStatus\" class=\"notice\" role=\"status\">Connect your wallet to continue. Transfers remain disabled if the canonical bridge script is incompatible.</div></section>";
const oldClaim=" const b=cfg.bridge,standard=same(sender,b.childStandard)&&same(to,b.parentStandard),custom=same(sender,b.childCustom)&&same(to,b.parentCustom);\n if(value!==0n||!standard&&!custom||!data.toLowerCase().startsWith(\"0x2e567b36\"))return null;\n const d=data.slice(10),token=toAddress(\"0x\"+wordAt(d,0)),recipient=toAddress(\"0x\"+wordAt(d,2)),amount=numAt(d,3);\n return{sender,to,index,l2Block,l1Block,timestamp,value,data,kind:\"vault shares\",token,recipient,amount};";
const newClaim=" const b=cfg.bridge,standard=same(sender,b.childStandard)&&same(to,b.parentStandard),custom=same(sender,b.childCustom)&&same(to,b.parentCustom);\n const reverse=same(sender,cyDxRoute.childGateway)&&same(to,cyDxRoute.parentGateway);\n if(value!==0n||(!standard&&!custom&&!reverse)||!data.toLowerCase().startsWith(\"0x2e567b36\"))return null;\n const d=data.slice(10),token=toAddress(\"0x\"+wordAt(d,0)),recipient=toAddress(\"0x\"+wordAt(d,2)),amount=numAt(d,3);\n if(reverse)return same(token,cyDxRoute.token)&&amount>0n?{sender,to,index,l2Block,l1Block,timestamp,value,data,kind:\"CYDx\",recipient,amount}:null;\n return{sender,to,index,l2Block,l1Block,timestamp,value,data,kind:\"vault shares\",token,recipient,amount};";
const oldLabel="(m.kind===\"CYD\"?fmt(m.amount)+\" CYD\":\"vault shares (\"+m.amount+\" raw units)\")";
const newLabel="(m.kind===\"CYD\"||m.kind===\"CYDx\"?fmt(m.amount)+\" \"+m.kind:\"vault shares (\"+m.amount+\" raw units)\")";
const overlay="\nconst cyDxRoute=Object.freeze({\n token:'0xf8cc3a8dbc3d100a79d2eff4492c7b809837ec0b',\n vault:'0xb63c69d13f3a3eeb44ae1a2aa4e2e0cb37c32ac4',\n parentGateway:'0xc1c1a534771ac216a40e96c7540b77e6e3910963',\n childGateway:'0xeb5e92c354d9099c39a75ca988e18bb788ccae74',\n parentRouter:'0x6a523739d9d3e794690587c0e643d221b5aeefb0',\n childRouter:'0x32675fd3705a4f9f57721cebeee0dbf755b28f91'\n});\nasync function requireCyDxRoute(){\n const r=cyDxRoute;\n if(!cfg||cfg.parent.chainId!==42161||cfg.child.chainId!==7333||!same(cfg.bridge.childRouter,r.childRouter)||!same(cfg.bridge.parentRouter,r.parentRouter))throw Error('CYDx route configuration is not verified.');\n const sel='0xbda009fe', mapping='0xa7e28d48';\n const [g,token,child,parentChild,parentToken,parentChain]=await Promise.all([\n   cAddr(r.childRouter,sel,aw(r.token)),cAddr(r.childGateway,mapping,aw(r.token)),\n   childRpc('eth_chainId'),\n   fetch(cfg.parent.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to:r.parentRouter,data:sel+aw(r.token)},'finalized']}),signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>toAddress(j.result)),\n   fetch(cfg.parent.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to:r.parentGateway,data:mapping+aw(r.token)},'finalized']}),signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>toAddress(j.result)),\n   fetch(cfg.parent.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_chainId',params:[]}),signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(j=>j.result)\n ]);\n if(!same(child,'0x1ca5')||!same(parentChain,'0xa4b1')||!same(g,r.childGateway)||!same(token,r.vault)||!same(parentChild,r.parentGateway)||!same(parentToken,r.vault))throw Error('CYDx gateway or token mapping changed; no transaction prepared.');\n}\nconst cyDxButton=document.getElementById('cydxAction');\nif(cyDxButton){\n cyDxButton.disabled=false;\n cyDxButton.addEventListener('click',async()=>{\n  const info=document.getElementById('cydxStatus');\n  const input=document.getElementById('cydxAmount');\n  if(cyDxButton.disabled||busy||settleBusy||ybbBusy)return;\n  cyDxButton.disabled=true;input.disabled=true;\n  try{\n   const n=units(input.value.trim());\n   if(!addr(account))throw Error('Connect your wallet at the top of the page first.');\n   const signer=account;\n   await requireCyDxRoute();await chain('child');\n   if(!same(signer,account)||!same((await request('eth_accounts'))[0],signer))throw Error('Wallet changed. Reconnect and retry.');\n   const r=cyDxRoute;\n   const [balance,allowance,decimals]=await Promise.all([\n    call(r.vault,'0x70a08231'+aw(signer)),call(r.vault,'0xdd62ed3e'+aw(signer)+aw(r.childGateway)),call(r.vault,'0x313ce567')\n   ]);\n   if(decimals!==18n||balance<n)throw Error('Not enough canonical CYDx or token metadata does not match.');\n   const reversal=allowance<n;\n   info.textContent=reversal?'Review the exact approval for the CYDx gateway in your wallet.':'Review the CYDx withdrawal in your wallet. It will still need the Arbitrum claim.';\n   const approvalValue=allowance===0n?n:0n;\n   const data=reversal?'0x095ea7b3'+aw(r.childGateway)+uw(approvalValue):'0x7b3a3c8b'+aw(r.token)+aw(signer)+uw(n)+uw(128n)+bytesWord('0x');\n   const h=await sendWallet('child',reversal?r.vault:r.childRouter,data);\n   info.textContent=(reversal?(approvalValue===0n?'Allowance reset submitted. Confirm, then approve the exact amount.':'Exact approval submitted. Confirm it, then continue the withdrawal.'):'CYDx withdrawal submitted. After confirmation, load this transaction in the Arbitrum claim panel below.')+' Transaction: '+h;\n   if(!reversal)document.getElementById('claimHash').value=h;\n  }catch(e){info.textContent=e?.code===4001?'Cancelled in wallet. No transaction submitted.':String(e?.shortMessage||e?.message||'CYDx route unavailable.').slice(0,220);}\n  finally{cyDxButton.disabled=false;input.disabled=false;}\n });\n}\n";
export function extendApp(js) {
  js=js.replace(/\r\n/g,'\n');
  if(js.split(oldClaim).length!==2||js.split(oldLabel).length!==2)return null;
  return js.replace(oldClaim,newClaim).replace(oldLabel,newLabel)
    .replace("No supported CYD or yield-bearing withdrawal message found in this receipt",'No supported CYD, CYDx, or yield-bearing withdrawal message found in this receipt')+'\n'+overlay;
}
export default {
  async fetch(request) {
    const p=new URL(request.url).pathname;
    if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    if(!publicPaths.has(p))return new Response('Not found',{status:404});
    try{
      const u=await fetch(upstream+p,{method:request.method,redirect:'manual',signal:AbortSignal.timeout(10000)});
      if(!u.ok)return new Response('Canonical bridge is temporarily unavailable.',{status:503,headers:{'Cache-Control':'no-store'}});
      const h=new Headers(u.headers);
      h.delete('Set-Cookie');
      h.set('X-Content-Type-Options','nosniff');
      if(p==='/'||p==='/api/config')h.set('Cache-Control','no-store');
      if(p==='/app.js'&&request.method==='GET'){
        const js=await u.text();h.delete('Content-Length');h.delete('Content-Encoding');h.delete('ETag');h.set('Cache-Control','no-store');
        const extended=extendApp(js);
        return new Response(extended??js,{headers:h});
      }
      if(p==='/style.css'&&request.method==='GET'){const css=await u.text(); for(const name of ['Content-Length','Content-Encoding','ETag'])h.delete(name);h.set('Cache-Control','no-store');return new Response(css+bridgeCss,{status:u.status,headers:h});}
      if(p!=='/'||request.method==='HEAD')return new Response(u.body,{status:u.status,headers:h});
      h.delete('Content-Length');h.delete('ETag');
      return bridgeLayout(new HTMLRewriter())
        .on('div.layout',{element(e){e.after(cyDxPanel,{html:true});}})
        .on('header nav a[href="/admin"]',{element(e){e.remove();}})
        .transform(new Response(u.body,{status:u.status,headers:h}));
    }catch(error){console.error("bridge upstream/markup",error instanceof Error ? error.message : "unknown");return new Response('Canonical bridge is temporarily unavailable.',{status:503,headers:{'Cache-Control':'no-store'}});}
  }
};
