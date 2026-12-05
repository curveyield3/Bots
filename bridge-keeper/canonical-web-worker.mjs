
const upstream='https://chain.curveyield.org';
const publicPaths=new Set(['/','/style.css','/app.js','/api/config','/layout.js']);
const layoutScript="\n(() => {\n'use strict';\nconst by=id=>document.getElementById(id);\nconst transfer=by('transferPanel'), asset=by('asset'), dir=by('direction'), layout=transfer?.parentElement;\nconst cydx=by('cydxPanel'), claim=by('bridgeClaim'), redeem=by('redeemAsset')?.closest('section');\nconst main=transfer?.closest('main'), amount=by('amount'), xAmount=by('cydxAmount'), action=by('action'), xAction=by('cydxAction'), conn=by('connect');\nif(![transfer,asset,dir,layout,cydx,claim,redeem,main,amount,xAmount,action,xAction,conn,by('recipient')].every(Boolean))return;\nconst chains={deposit:['Arbitrum One','CurveYield Chain'],withdraw:['CurveYield Chain','Arbitrum One']};\nconst el=(tag,cls,txt)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(txt)a.textContent=txt;return a};\nconst button=(cls,text)=>{const b=el('button',cls,text);b.type='button';return b};\nconst pane=(title,...kids)=>{const s=el('div','v9-well');s.append(el('span','v9-label',title),...kids);return s};\nconst disclosure=(title,...kids)=>{const d=el('details','v9-details');d.append(el('summary','',title),...kids);return d};\nconst label=(input,title)=>{const l=el('label','v9-sr',title);l.htmlFor=input.id;return l};\nconst picker=el('select','v9-chip');picker.id='bridgeAssetPicker';\nconst payAmount=el('div','v9-amount'), source=el('span','v9-chain'), dst=el('span','v9-chain'), receiveAsset=el('span','v9-token'), estimate=el('span','v9-estimate','\\u2014');\namount.setAttribute('aria-label','Amount to bridge');xAmount.setAttribute('aria-label','CYDx amount to bridge');\npayAmount.append(amount,xAmount,label(picker,'Asset to bridge'),picker);\nconst receive=el('div','v9-amount');receive.append(estimate,receiveAsset);\nconst openWallet=button('primary full v9-connect','Connect wallet');openWallet.addEventListener('click',()=>conn.click());\r\nconst resume=button('primary full v9-resume','Refresh CYD balance and approval');resume.addEventListener('click',()=>by('refresh').click());\r\nconst swap=button('v9-swap','\\u2193');swap.setAttribute('aria-label','Reverse bridge direction');\nconst balanceLine=el('div','v9-balance');const blocked=button('primary full v9-blocked','');blocked.disabled=true;\r\nconst hint=el('div','v9-hint');hint.setAttribute('role','status');\nconst tabs=el('nav','v9-tabs');tabs.setAttribute('aria-label','Bridge views');\nconst t=button('','Transfer'), a=button('','Activity');\nconst activity=el('section','v9-activity');activity.id='bridgeActivity';activity.setAttribute('aria-label','Bridge activity');\ntabs.append(t,a);\nconst details=disclosure('Transfer details',el('span','v9-label','Destination wallet'),by('recipient'),by('balance'),by('refresh'));\nconst network=layout.querySelector('.bridge-secondary');\nconst extras=disclosure('Redeem vault shares',redeem);\nconst publicStatus=by('health');\nconst oldNav=main.querySelector('.bridge-jumps'), oldTitle=main.querySelector('h1'), oldIntro=main.querySelector('.intro');\nconst provenance=main.querySelector(':scope > details');\nconst standard=el('div','v9-notes'); standard.append(by('flow'),by('yieldOptions'),by('result'));\nconst xStatus=by('cydxStatus'); xStatus.classList.add('v9-x-status');\nif(network)activity.append(claim,extras,network); else activity.append(claim,extras);\nif(publicStatus)activity.append(publicStatus); if(provenance)activity.append(provenance);\nmain.insertBefore(tabs,layout); main.append(activity);\ntransfer.replaceChildren(pane('You pay',source,payAmount,balanceLine),swap,pane('You receive',dst,receive),openWallet,resume,blocked,action,xAction,hint,standard,xStatus,details,asset,dir);\nasset.hidden=true;dir.hidden=true;\noldNav?.remove();oldIntro?.remove();oldTitle?.classList.add('v9-sr');cydx.remove();\nlet type='canonical', lastDir=dir.value,changing=false;\nfunction syncOptions(){\n const current=type==='cydx'?'__cydx__':asset.value;\n picker.replaceChildren(...Array.from(asset.options).filter(o=>o.value&&!o.disabled).map(o=>new Option(o.textContent.split(' \\u00b7 ')[0],o.value)),new Option('CYDx (outbound only)','__cydx__'));\n picker.value=current;\n if(!picker.value&&picker.options.length)picker.selectedIndex=0;\n paint();\n}\nfunction paint(){\n const x=type==='cydx', wd=dir.value==='withdraw';\n const [c1,c2]=chains[wd?'withdraw':'deposit'];\r\n transfer.dataset.bridgeAsset=x?'CYDx':asset.value;\n source.textContent=c1;dst.textContent=c2;receiveAsset.textContent=x?'CYDx':(picker.selectedOptions[0]?.textContent??'');\n  const connected=conn.textContent.trim()!=='Connect wallet';\n const needsRefresh=connected&&!x&&action.disabled&&action.textContent.trim()==='Refresh on source network';\r\n const busy=connected&&(x?xAmount.disabled:dir.disabled);\n const inboundLow=connected&&!x&&!busy&&!needsRefresh&&asset.value==='CYD'&&action.disabled&&amount.value.trim()!=='';\n blocked.hidden=!busy&&!inboundLow;\n blocked.textContent=busy?'Checking the wallet…':'Not enough CYD';\n const available=by('balance').textContent.trim().split(' · ')[0];\n balanceLine.hidden=!connected||x||!available.startsWith('Available:');\n balanceLine.textContent=balanceLine.hidden?'':available;\n amount.hidden=x;xAmount.hidden=!x;openWallet.hidden=connected;resume.hidden=!needsRefresh||busy;resume.disabled=by('refresh').disabled;action.hidden=x||!connected||needsRefresh||busy||inboundLow;xAction.hidden=!x||!connected||busy;standard.hidden=x;xStatus.hidden=!x||!connected;\n swap.disabled=x;swap.title=x?'CYDx is available only from CurveYield to Arbitrum One.':'Reverse direction';\n hint.textContent=x?'CYDx is outbound only. Claim on Arbitrum One in Activity.':wd?'After confirmation, claim on Arbitrum One in Activity.':'';\n hint.hidden=!hint.textContent;\n}\nfunction updateDirection(value){\n if(dir.value!==value){dir.value=value;dir.dispatchEvent(new Event('change',{bubbles:true}));}\n}\npicker.addEventListener('change',()=>{\n if(changing)return;changing=true;\n try{\n  if(picker.value==='__cydx__'){if(type!=='cydx')lastDir=dir.value;type='cydx';updateDirection('withdraw');}\n  else{\n   if(type==='cydx'){type='canonical';updateDirection(lastDir);}\n   if(asset.value!==picker.value){asset.value=picker.value;asset.dispatchEvent(new Event('change',{bubbles:true}));}\n  }\n }finally{changing=false;syncOptions();}\n});\nswap.addEventListener('click',()=>{if(type==='cydx')return;updateDirection(dir.value==='withdraw'?'deposit':'withdraw');paint();});\nconst ctaObserver=new MutationObserver(paint);ctaObserver.observe(conn,{childList:true,subtree:true,characterData:true});ctaObserver.observe(action,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled']});ctaObserver.observe(by('refresh'),{attributes:true,attributeFilter:['disabled']});ctaObserver.observe(dir,{attributes:true,attributeFilter:['disabled']});ctaObserver.observe(xAmount,{attributes:true,attributeFilter:['disabled']});ctaObserver.observe(by('balance'),{childList:true,subtree:true,characterData:true});amount.addEventListener('input',()=>queueMicrotask(paint)); dir.addEventListener('change',paint);asset.addEventListener('change',()=>{if(!changing)syncOptions()});\nnew MutationObserver(()=>{if(!changing)syncOptions()}).observe(asset,{childList:true,subtree:true,attributes:true,characterData:true});\nconst result=by('result');\nconst cleanIdle=()=>{result.hidden=result.textContent.trim()==='No transaction submitted.';};\nnew MutationObserver(cleanIdle).observe(result,{childList:true,subtree:true,characterData:true});cleanIdle();\nfunction view(showActivity){\n layout.hidden=showActivity;activity.hidden=!showActivity;\n t.setAttribute('aria-pressed',String(!showActivity));a.setAttribute('aria-pressed',String(showActivity));\n}\nt.addEventListener('click',()=>view(false));a.addEventListener('click',()=>view(true));\nmain.classList.add('v9-ready');view(location.hash==='#bridgeClaim'||location.hash==='#bridgeActivity');syncOptions();\n})();";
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


/* cy-bridge-layout-v9 */
body:has(.v9-ready){background:#080e17}
main.v9-ready[data-page="bridge"]{width:min(100%,510px);padding:clamp(12px,5vh,48px) 13px 32px}
.v9-ready [hidden]{display:none!important}
.v9-tabs{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:3px;margin:0 0 10px;background:#0a111d;border:1px solid #223142;border-radius:11px}
.v9-tabs button{padding:6px 10px;min-height:32px;background:transparent;border:0;border-radius:7px;font-size:13px;color:#a5b6c3}
.v9-tabs button[aria-pressed="true"]{background:#172232;color:#eff9f6}
.v9-ready #transferPanel{display:block;background:transparent;border:0;box-shadow:none;padding:0;margin:0;position:relative}
.v9-ready .v9-well{position:relative;display:grid;grid-template-columns:1fr auto;align-items:start;gap:5px 8px;background:#141e2b;border:1px solid #202e3d;border-radius:13px;padding:12px 15px;min-height:94px}
.v9-ready .v9-well + .v9-well,.v9-swap + .v9-well{margin-top:4px}
.v9-ready .v9-label{color:#a6b9c4;font-size:12px}
.v9-ready .v9-chain{font-size:12px;color:#a9c0c7;text-align:right}
.v9-ready .v9-amount{display:flex;align-items:center;gap:8px;grid-column:1/-1;min-width:0}
.v9-ready .v9-amount input{width:0;min-width:0;flex:1 1 auto;min-height:38px;font-size:clamp(25px,6vw,36px);padding:0 0 0 1px;background:transparent;border:0;border-radius:4px;font-variant-numeric:tabular-nums}
.v9-ready .v9-amount input::placeholder{color:#9ba8b6}
.v9-ready .v9-estimate{flex:1;color:#9ba8b6;font-size:clamp(26px,6vw,36px);line-height:1.1;min-height:38px}
.v9-ready select.v9-chip,.v9-ready .v9-token{width:auto;max-width:48%;padding:6px 9px;min-height:33px;font-size:14px;font-weight:700;border-radius:8px;background:#71e1b5;color:#102a25;border:0}
.v9-ready .v9-token{background:#263849;color:#e7f6f1;display:flex;align-items:center;overflow-wrap:anywhere}
.v9-ready .v9-swap{position:absolute;z-index:1;left:50%;top:79px;transform:translateX(-50%);padding:0;width:32px;height:32px;min-height:32px;border:3px solid #080e17;background:#1b2938;color:#defaf2;font-size:17px;font-weight:500}
.v9-ready #action,.v9-ready #cydxAction,.v9-ready .v9-connect,.v9-ready .v9-resume,.v9-ready .v9-blocked{display:block;width:100%;min-height:48px;margin:5px 0 0;border-radius:11px;font-size:16px}
.v9-ready #action:disabled,.v9-ready #cydxAction:disabled{opacity:1;background:#182533;color:#9cafbf}
.v9-ready #transferPanel #flow{margin-top:6px}
.v9-ready .v9-hint{color:#acc4ce;font-size:12px;padding:7px 2px 0}
.v9-ready .v9-details{margin:5px 0;padding:4px 2px;font-size:13px}
.v9-ready #transferPanel #result,.v9-ready .v9-x-status{border:none;padding:1px 3px;margin:5px 0}
.v9-ready .v9-activity{background:#141e2b;border:1px solid #202e3d;border-radius:13px;padding:12px 15px;color:#e9f5f0}
.v9-ready .v9-activity .panel{background:transparent;border:0;box-shadow:none;padding:0;margin:0 0 8px}
.v9-ready .v9-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:350px){.v9-ready .v9-well{padding-inline:10px}.v9-ready .v9-chain{font-size:11px}}
.v9-ready #transferPanel[data-bridge-asset="CYD"] #flow{display:none!important}
@media(max-height:550px){main.v9-ready[data-page="bridge"]{padding-top:8px}}



.v9-ready .v9-balance{grid-column:1/-1;font-size:11px;color:#535d6b;line-height:1.1}
/* CurveYield home palette: warm white, gold and ink. */
body:has(.v9-ready){
 color-scheme:light;--bg:#fff;--panel:#fff;--line:#e5dcc8;--muted:#535d6b;--accent:#825200;
 background:#fff;color:#0b1626
}
body:has(.v9-ready) header{background:#fff;border-color:#eee3ce}
body:has(.v9-ready) header .ok{color:#825200}
body:has(.v9-ready) header #connect{background:#fff7e6;border-color:#e8d6a5;color:#0b1626}
body:has(.v9-ready) footer{color:#585f6e}
.v9-ready .v9-tabs{background:#fffdf8;border-color:#eadfc7}
.v9-ready .v9-tabs button{color:#525b68}
.v9-ready .v9-tabs button[aria-pressed="true"]{background:#fff1ce;color:#5c3900}
.v9-ready .v9-well,.v9-ready .v9-activity{background:#fffdf8;border-color:#eadfc7;color:#0b1626}
.v9-ready .v9-label,.v9-ready .v9-chain,.v9-ready .v9-hint{color:#535d6b}
.v9-ready .v9-amount input,.v9-ready .v9-estimate{color:#0b1626}
.v9-ready .v9-amount input::placeholder{color:#657180}
.v9-ready select.v9-chip,.v9-ready .v9-token{background:#ffe393;color:#281900}
.v9-ready .v9-token{background:#fff1ce}
.v9-ready .v9-swap{background:#fff1ce;color:#5c3900;border-color:#fff}
.v9-ready #action,.v9-ready #cydxAction,.v9-ready .v9-connect,.v9-ready .v9-resume,.v9-ready .v9-blocked{background:linear-gradient(100deg,#ffd766,#f5b31a);color:#241700;border:1px solid #d99100}
.v9-ready #action:disabled,.v9-ready #cydxAction:disabled,.v9-ready .v9-resume:disabled,.v9-ready .v9-blocked:disabled{background:#f4f2ec;color:#626979;border-color:#e9e3d3}
.v9-ready :is(input,select,button):not(.v9-chip):not(.v9-connect):not(.v9-resume):not(.v9-blocked):not(#action):not(#cydxAction):not(.v9-swap):not(.v9-tabs button):not(.v9-amount input){background:#fff;color:#0b1626;border-color:#ded6c0}
.v9-ready .v9-activity :is(button.primary){background:#ffd766!important;border-color:#d99100!important;color:#281900!important}
.v9-ready .notice,.v9-ready #transferPanel #flow,.v9-ready #transferPanel #refresh{color:#4d5767}
.v9-ready .label,.v9-ready #transferPanel #recipient[readonly]{color:#414c5e}
.v9-ready :is(a,button,input,select,summary):focus-visible{outline-color:#825200}

`;
function bridgeLayout(rewriter){
  rewriter.on('head',{element(e){e.append('<script defer src="/layout.js?v=11"></script>',{html:true});}});
  let mainSection=0;
  return rewriter
    .on('link[href="/style.css"]',{element(e){e.setAttribute('href','/style.css?v=11');}})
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
const fastApprovalAnchor='const n=units($("amount").value.trim());const dep=$("direction").value==="deposit";await refresh();if(!readOK||n>balance)throw Error("Insufficient CYD or source network unavailable.");';
const fastApprovalCode=`const n=units($("amount").value.trim());const dep=$("direction").value==="deposit";
if(dep&&readOK&&allowance<n){
  const signer=account, tx={from:signer,to:cfg.cyd,data:"0x095ea7b3"+aw(cfg.inbox)+uw(n),value:"0x0"};
  const [chainId,accounts]=await Promise.all([request("eth_chainId"),request("eth_accounts")]);
  if(String(chainId).toLowerCase()!==cfg.parent.hex||accounts?.[0]?.toLowerCase()!==signer.toLowerCase())throw Error("Wallet account or network changed. Refresh and try again.");
  const hash=await request("eth_sendTransaction",[tx]);
  status("Approval submitted. Wait for confirmation, then refresh. Transaction: "+hash);
  readOK=false;return;
}
await refresh();if(!readOK||n>balance)throw Error("Insufficient CYD or source network unavailable.");
if(dep&&allowance<n)throw Error("CYD allowance changed. Review the updated approval button and try again.");`;
const serialCYDReads='balance=await call(cfg.cyd,"0x70a08231"+aw(account));allowance=await call(cfg.cyd,"0xdd62ed3e"+aw(account)+aw(cfg.inbox))';
const parallelCYDReads='[balance,allowance]=await Promise.all([call(cfg.cyd,"0x70a08231"+aw(account)),call(cfg.cyd,"0xdd62ed3e"+aw(account)+aw(cfg.inbox))])';
export function speedUpApproval(source){
 if(source.split(fastApprovalAnchor).length!==2)return source;
 return source.replace(fastApprovalAnchor,fastApprovalCode).replace(serialCYDReads,parallelCYDReads);
}
export function extendApp(js) {
  js=js.replace(/\r\n/g,'\n');
  if(js.split(oldClaim).length!==2||js.split(oldLabel).length!==2)return null;
  return speedUpApproval(js).replace(oldClaim,newClaim).replace(oldLabel,newLabel)
    .replace("No supported CYD or yield-bearing withdrawal message found in this receipt",'No supported CYD, CYDx, or yield-bearing withdrawal message found in this receipt')+'\n'+overlay;
}
export default {
  async fetch(request) {
    const p=new URL(request.url).pathname;
    if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    if(!publicPaths.has(p))return new Response('Not found',{status:404});
    try{
      if(p==='/layout.js')return new Response(request.method==='HEAD'?null:layoutScript,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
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
