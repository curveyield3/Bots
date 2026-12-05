// SPDX-License-Identifier: GPL-3.0-only
// Six-digit verification image for a JS-only Worker. No answer in image metadata.
const glyphs=[
  ['01110','11011','11011','11011','11011','11011','01110'],
  ['00110','01110','00110','00110','00110','00110','01111'],
  ['01110','11011','00011','00110','01100','11000','11111'],
  ['11110','00011','00011','01110','00011','00011','11110'],
  ['00110','01110','10110','10110','11111','00110','00110'],
  ['11111','11000','11000','11110','00011','00011','11110'],
  ['00111','01100','11000','11110','11011','11011','01110'],
  ['11111','00011','00110','00110','01100','01100','01100'],
  ['01110','11011','11011','01110','11011','11011','01110'],
  ['01110','11011','11011','01111','00011','00110','11100']
];
const w=260,h=92,signature=new Uint8Array([137,80,78,71,13,10,26,10]);
const be=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
const concat=(...parts)=>{const result=new Uint8Array(parts.reduce((a,b)=>a+b.length,0));let o=0;for(const p of parts){result.set(p,o);o+=p.length;}return result;};
const crc32=parts=>{let c=0xffffffff;for(const p of parts)for(const v of p){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
const chunk=(name,body)=>{const key=new TextEncoder().encode(name);return concat(be(body.length),key,body,be(crc32([key,body])));};
function storedZlib(bytes){
  let a=1,b=0;for(const x of bytes){a=(a+x)%65521;b=(b+a)%65521;}
  const n=bytes.length,l=(~n)&65535;
  return concat(new Uint8Array([0x78,0x01,0x01,n,n>>>8,l,l>>>8]),bytes,be((b<<16)|a));
}
export async function renderGuardWorkerPng(){
  const pool=crypto.getRandomValues(new Uint8Array(8192));let k=0;
  const random=max=>{const lim=256-256%max;let b;do{b=pool[k++];if(b===undefined)throw Error('Entropy budget exceeded');}while(b>=lim);return b%max;};
  const data=new Uint8Array((w+1)*h);
  const point=(x,y,c)=>{if(x>=0&&x<w&&y>=0&&y<h)data[y*(w+1)+x+1]=c;};
  for(let y=0;y<h;y++)data.fill(249,y*(w+1)+1,(y+1)*(w+1));
  for(let i=0;i<930;i++){const x=(random(65)*4+random(4))%w,y=random(h);point(x,y,172+random(61));}
  let answer='';
  for(let j=0;j<6;j++){
    const digit=random(10);answer+=digit;
    const scale=5+random(2),x0=15+j*40+random(7),y0=19+random(14)-j%2*7,lean=random(5)-2;
    const ink=24+random(27);
    for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(glyphs[digit][y][x]==='1'){
      for(let py=0;py<scale;py++)for(let px=0;px<scale;px++)point(x0+x*scale+px+Math.round(lean*(y-3)/2),y0+y*scale+py,ink);
    }
  }
  for(let x=0;x<w;x++)point(x,47+Math.round(9*Math.sin(x/20)),138);
  const ihdr=concat(be(w),be(h),new Uint8Array([8,0,0,0,0]));
  return {answer,bytes:concat(signature,chunk('IHDR',ihdr),chunk('IDAT',storedZlib(data)),chunk('IEND',new Uint8Array()))};
}
