const byId=(id)=>document.getElementById(id);
const from=byId('from'), to=byId('to'), amount=byId('amount'), receive=byId('receive');
const update=()=>{to.textContent=from.selectedIndex===0?'Arbitrum':'CurveYield Chain';const v=amount.value.trim();const valid=/^(?:\d+(?:\.\d{0,18})?|\.\d{1,18})$/.test(v);amount.toggleAttribute('aria-invalid',Boolean(v&&!valid));receive.textContent=valid?(v.startsWith('.')?'0'+v:v):'0.00';};
from.addEventListener('change',update);amount.addEventListener('input',update);
document.querySelector('.flip').addEventListener('click',()=>{from.selectedIndex=1-from.selectedIndex;update();});
for(const btn of document.querySelectorAll('[data-mode]'))btn.addEventListener('click',()=>{
 const assisted=btn.dataset.mode==='assisted';
 for(const item of document.querySelectorAll('[data-mode]'))item.setAttribute('aria-pressed',String(item===btn));
 byId('modecopy').textContent=assisted?'One transaction on supported wallets. The keeper completes delivery after the bridge reaches finality.':'Use the canonical route without the assisted fee. Withdrawals to Arbitrum may require a separate claim.';
 byId('protocol').textContent=assisted?'About $0.30':'No assisted fee';
 byId('networklabel').textContent=assisted?'Keeper gas':'Network gas';
 byId('network').textContent=assisted?'Quoted before signing':'Paid directly by the user';
});
update();
