// Owner Mode: game boot, loop and state. Game logic below is moved verbatim from the original single-file
// build (index_v1_backup.html); engine edits are marked "ENGINE:" and only touch rendering, camera hooks,
// event emits, interiors and the capture clock. Gameplay, economy, missions and UI text are unchanged.
import * as THREE from 'three';
import engine,{LAYERS} from './render.js';
import assets from './assets.js';
import {clock,installCapture} from './capture.js';
import {createInteriorManager} from './interiors/index.js';
import * as SL from './stadium-layout.js'; // WALK-IN STADIUM (2026-12-16): shared walkable model (floors, risers, ceilings)
import * as NPCR from './npc-roster.js';import * as DLG from './dialogue.js'; // build 4: talkable people (data-driven roster + dialogue panel)
// ENGINE: tiny event bus shared with builder modules (world, characters, cameras, audio, interiors)
const bus={_h:{},on(t,f){(this._h[t]=this._h[t]||[]).push(f);return()=>{this._h[t]=this._h[t].filter(x=>x!==f)}},emit(t,d){for(const f of(this._h[t]||[]).concat(this._h['*']||[]))try{f(d,t)}catch(e){console.warn('[bus]',t,e)}}};
let _mark=0;const tag=part=>{for(let i=_mark;i<scene.children.length;i++){const o=scene.children[i];if(!o.userData.part)o.userData.part=part}_mark=scene.children.length};
const PEOPLE=[];
const $=s=>document.querySelector(s);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const money=n=>{const a=Math.abs(n),s=n<0?'-$':'$';return a>=1e6?s+(a/1e6).toFixed(2)+'M':a>=1e3?s+Math.round(a/1e3)+'K':s+Math.round(a)};
const num=n=>Math.round(n).toLocaleString('en-US');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='ownerModeSave_v1',SEASON=20;
const OPP=['Riverside Athletic','Port Royal United','Sierra Norte CF','Ironworks FC','Coral Coast','Northgate Rovers','Lakeshore City','Mesa Verde FC','Old Harbour Town','Union Pines','Atlas Valley','Real Costa Azul'];
const SPONS=[
 {name:'LuckyChain Casino',pay:1.1e6,hype:-2,why:'Biggest cheque in town. Fans hate the logo.'},
 {name:'Coastline Bank',pay:700e3,hype:0,why:'Safe, boring, reliable.'},
 {name:'Pelican Energy',pay:820e3,hype:-1,why:'Loud brand. Some parents complain.'},
 {name:'Plaza Brewing Co.',pay:520e3,hype:1,why:'Local favorite. Fans like it.'},
 {name:'Volt Motors',pay:900e3,hype:0,why:'Electric cars. Wants stadium buzz.'},
 {name:'Children\'s Hospital Fund',pay:150e3,hype:2,why:'Charity shirt. Tiny money, big goodwill.'},
 {name:'Sunstreet Telecom',pay:760e3,hype:0,why:'Wants its name on the stadium Wi-Fi.'}];
const offers=()=>SPONS.slice().sort(()=>Math.random()-.5).slice(0,3).map(o=>({...o,pay:Math.round(o.pay*(.85+Math.random()*.3)/1e3)*1e3}));
const NEXT=()=>({social:0,bill:0,clinic:0,influ:0,event:0});
const fresh=n=>({name:n||'Capital City CF',cash:12e6,start:12e6,match:0,season:1,hype:45,team:58,cap:45000,seatLvl:0,pitchLvl:0,screen:false,roof:false,concertAt:-9,ticket:35,family:false,food:9,tier:0,kiosks:20,jersey:70,kit:0,online:false,suites:20,suitePrice:3000,park:15,shuttle:false,wage:1,stars:0,sponsor:null,offers:offers(),next:NEXT(),rec:[0,0,0],last:null});
let S=null;try{const j=JSON.parse(localStorage.getItem(KEY));if(j&&j.next&&j.rec)S=j}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
let tt;const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2200)};
const pay=c=>{if(S.cash<c){toast('Not enough cash for that.');return false}S.cash-=c;return true};

/* ---------- economy ---------- */
const WAGE=[400e3,800e3,1.3e6,2e6],EV=[['No event',0,0,0],['DJ set on the plaza',80e3,.04,1],['Food truck festival',120e3,.06,2],['Club legends meet & greet',200e3,.1,4]];
function sim(live){
 const n=S.next,h=S.hype+(n.social?3:0)+(n.clinic?2:0),tp=S.family?S.ticket*.8:S.ticket;
 let d=(20000+h*450+(S.team-50)*250)*(1+(n.bill?.12:0)+(n.influ?.06:0)+EV[n.event][2])*Math.exp(-(tp-30)/60)*Math.exp(-S.park*(S.shuttle?.5:1)/140)*(S.family?1.1:1)*(S.screen?1.03:1);
 if(live)d*=.88+Math.random()*.24;
 const att=Math.round(clamp(d,3000,S.cap));
 const buy=clamp(.9-(S.food-6)*.045+S.tier*.06,.08,.97)*(n.event==2?1.15:1),want=att*buy*1.7,served=Math.min(want,S.kiosks*1500);
 const queue=want>served?Math.round((1-served/want)*100):0;
 const occ=clamp(1.15-S.suitePrice/7000+h/250,.1,1);
 const rev={Tickets:att*tp,'Food & drink':served*S.food*(1+S.tier*.1),'Team store':att*.05*Math.exp(-(S.jersey-60)/55)*(S.kit>0?1.7:1)*(1+h/150)*S.jersey+(S.online?60e3+h*2500:0),'VIP suites':Math.round(S.suites*occ)*S.suitePrice,Parking:att/3.2*(S.shuttle?.65:1)*S.park,Sponsor:S.sponsor?S.sponsor.pay:0,'TV & media':600e3+h*8e3};
 const cost={Wages:WAGE[S.wage],'Match-day staff':200e3+att*3.5+S.kiosks*6e3+S.suites*4e3+(S.shuttle?40e3:0),'Stadium loan':900e3};
 const tr=Object.values(rev).reduce((a,b)=>a+b,0),tc=Object.values(cost).reduce((a,b)=>a+b,0);
 return {att,cap:S.cap,rev,cost,tr,tc,net:tr-tc,queue,occ,tp};
}

/* ---------- 3D world ---------- */
const host=$('#game');let R;try{R=engine.createRenderer(host)}catch(e){const b=$('#bStart');window.__ready=true;b.disabled=true;b.innerHTML='Your browser has 3D turned off<small>Chrome: Settings → System → turn on "Use graphics acceleration when available" → Relaunch. Or open this in Safari.</small>';throw e}
// ENGINE: pixel ratio, shadow type and canvas attach now live in render.js (per quality tier)
const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(60,1,.5,1000);let dayTex,nightTex;
{const c=document.createElement('canvas');c.width=2;c.height=512;const g=c.getContext('2d'),gr=g.createLinearGradient(0,0,0,512);gr.addColorStop(0,'#2a1d55');gr.addColorStop(.45,'#c8577a');gr.addColorStop(.72,'#ff9a62');gr.addColorStop(1,'#ffd9a0');g.fillStyle=gr;g.fillRect(0,0,2,512);scene.background=dayTex=new THREE.CanvasTexture(c)}
scene.fog=new THREE.Fog(0xf2a07a,170,460);
const hemi=new THREE.HemisphereLight(0xffe6cc,0x50607a,.8);scene.add(hemi);
const sun=engine.createSun(0xffc28a,1.1);sun.position.set(-140,110,70);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-170,right:170,top:170,bottom:-170,far:500});scene.add(sun);tag('lights');
const M=(c,o={})=>new THREE.MeshStandardMaterial({color:c,roughness:.85,...o});
const colliders=[],WINM=[];
function box(w,h,d,mat,x,y,z,ry=0,p=scene){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),typeof mat=='number'?M(mat):mat);m.position.set(x,y,z);m.rotation.y=ry;m.castShadow=m.receiveShadow=true;p.add(m);return m}
const solid=(w,h,d,mat,x,z)=>{colliders.push({x,z,hw:w/2,hd:d/2});return box(w,h,d,mat,x,h/2,z)};
function inst(mat,list,geo){const im=new THREE.InstancedMesh(geo||new THREE.BoxGeometry(1,1,1),mat,list.length),o=new THREE.Object3D();
 list.forEach((p,i)=>{o.position.set(p[0],p[1],p[2]);o.scale.set(p[3],p[4],p[5]);o.rotation.set(p[7]||0,p[6]||0,0);o.updateMatrix();im.setMatrixAt(i,o.matrix)});
 im.castShadow=im.receiveShadow=true;scene.add(im);return im}
function winTex(base,lit){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');g.fillStyle=base;g.fillRect(0,0,128,128);
 for(let y=6;y<128;y+=16)for(let x=6;x<128;x+=16){g.fillStyle=Math.random()<.45?lit:'#1d2b3c';g.fillRect(x,y,10,10)}return c}
function bld(w,h,d,col,x,z,cv){const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(Math.max(1,w/6),Math.max(1,h/5));
 const m=new THREE.MeshStandardMaterial({color:col,map:t,roughness:.55,emissive:0xffb070,emissiveMap:t,emissiveIntensity:.3});WINM.push(m);return solid(w,h,d,m,x,z)}

// ground, plaza, roads
const ground=new THREE.Mesh(new THREE.PlaneGeometry(700,700),M(0x8a9f62));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
const plaza=new THREE.Mesh(new THREE.CircleGeometry(112,64),M(0xdccbb0));plaza.rotation.x=-Math.PI/2;plaza.position.y=.02;plaza.scale.set(1,.92,1);plaza.receiveShadow=true;scene.add(plaza);
const asphalt=M(0x3a3d46);
[[0,130,270,12],[0,-130,270,12],[130,0,12,270],[-130,0,12,270]].forEach(r=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(r[2],r[3]),asphalt);m.rotation.x=-Math.PI/2;m.position.set(r[0],.04,r[1]);m.receiveShadow=true;scene.add(m)});
const lot=new THREE.Mesh(new THREE.PlaneGeometry(36,32),asphalt);lot.rotation.x=-Math.PI/2;lot.position.set(102,.05,62);scene.add(lot);tag('ground-roads');ground.name='ground';plaza.name='plaza';lot.name='parking-lot';
// city blocks beyond the ring road
{const sand=winTex('#d9b48a','#ffe2a8'),cream=winTex('#efe2cc','#ffd58a');let k=0;
 for(let a=-150;a<=150;a+=30)for(const [x,z] of [[a,-168],[a,168],[-168,a],[168,a]]){const h=14+((k++*37)%26);const t=new THREE.CanvasTexture(k%2?sand:cream);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(4,h/5);box(24,h,24,new THREE.MeshStandardMaterial({color:0xffffff,map:t,emissive:0xffa060,emissiveMap:t,emissiveIntensity:.25}),x,h/2,z)}}
tag('city-blocks');

// pitch
{const c=document.createElement('canvas');c.width=1024;c.height=672;const g=c.getContext('2d');
 for(let i=0;i<16;i++){g.fillStyle=i%2?'#3f9b4a':'#4aab55';g.fillRect(i*64,0,64,672)}
 g.strokeStyle='#fff';g.lineWidth=5;g.strokeRect(20,20,984,632);g.beginPath();g.moveTo(512,20);g.lineTo(512,652);g.stroke();g.beginPath();g.arc(512,336,85,0,7);g.stroke();
 [[20,186,150,300],[854,186,150,300],[20,266,50,140],[954,266,50,140]].forEach(r=>g.strokeRect(...r));
 const p=new THREE.Mesh(new THREE.PlaneGeometry(70,46),new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(c),roughness:.95}));p.rotation.x=-Math.PI/2;p.position.y=.06;p.receiveShadow=true;scene.add(p);
 const grass=new THREE.Mesh(new THREE.PlaneGeometry(86,62),M(0x3c8a44));grass.rotation.x=-Math.PI/2;grass.position.y=.05;scene.add(grass);
 for(const s of[-1,1]){box(.3,2.4,7.4,0xffffff,s*35.3,1.2,0);box(2,.2,7.4,0xeeeeee,s*36.3,2.4,0)}}
tag('pitch');

// stadium bowl: rounded rectangle (superellipse) like a modern European super-stadium
const RX0=42,RZ0=30,NP=4,GAP=Math.PI/2,GW=.15;
const sp=(t,k)=>{const c=Math.cos(t),s=Math.sin(t);return[Math.sign(c)*Math.abs(c)**(2/NP)*(RX0+k*18),Math.sign(s)*Math.abs(s)**(2/NP)*(RZ0+k*15)]};
const inGap=t=>Math.abs(Math.atan2(Math.sin(t-GAP),Math.cos(t-GAP)))<GW;
const SEG=80,segs=[];
for(let i=0;i<SEG;i++){const t=(i+.5)/SEG*Math.PI*2;if(inGap(t))continue;segs.push(t)}
function seg(t,k){const a=sp(t-Math.PI/SEG,k),b=sp(t+Math.PI/SEG,k),[x,z]=sp(t,k);return{x,z,L:Math.hypot(b[0]-a[0],b[1]-a[1])*1.06,ry:Math.atan2(-(b[1]-a[1]),b[0]-a[0])}}
const crowdBase=[],crowdUp=[[],[],[]];
function tierRing(k,y0,h,depth,store){const out=[];segs.forEach(t=>{const s=seg(t,k);out.push([s.x,y0+h/2,s.z,s.L,h,depth,s.ry]);
 if(store)for(let q=0;q<4;q++)for(let r=0;r<2;r++){const u=(q+.5)/4-.5,tt=t+u*Math.PI*2/SEG,kk=k+(r?.04:-.04),[cx,cz]=sp(tt,kk);store.push([cx,y0+h+.45,cz])}});return out}
const seatT=M(0x158f86),seatL=M(0x1fb8a6),steel=M(0xc3cad4,{metalness:.55,roughness:.35}),white=M(0xf4f1ea);
for(let j=0;j<4;j++)inst(j%2?seatL:seatT,tierRing(.12+.25*j,0,1.4+j*2.1,4.4,crowdBase));
const upper=[1,2,3].map(L=>inst(L%2?seatT:seatL,tierRing(.55+.15*L,9+(L-1)*3.2,3,3.8,crowdUp[L-1])));
inst(steel,tierRing(1.1,0,24,1.2));
[5,10,15,20].forEach(y=>inst(M(0xe6ebf1,{metalness:.7,roughness:.25}),tierRing(1.15,y,1.1,.6)));
const ledM=M(0x17c3b2,{emissive:0x17c3b2,emissiveIntensity:.9});inst(ledM,tierRing(1.15,22.6,.5,.4));
const roof=inst(white,tierRing(.72,25,.8,22));tag('stadium-bowl');roof.name='stadium-roof';
// retractable roof panels
const roofPanels=[];for(let i=0;i<6;i++){const m=box(14,.6,52,M(0xe8ecf2,{metalness:.4,roughness:.4}),-35+7+i*14,26,0);m.userData.x=m.position.x;m.visible=false;roofPanels.push(m)}tag('roof-panels');
// corner towers
[Math.PI/4,3*Math.PI/4,5*Math.PI/4,7*Math.PI/4].forEach(t=>{const[x,z]=sp(t,1.32);const c=new THREE.Mesh(new THREE.CylinderGeometry(5,5,28,24),steel);c.position.set(x,14,z);c.castShadow=true;scene.add(c);colliders.push({x,z,hw:5,hd:5});
 for(let y=4;y<28;y+=5){const r=new THREE.Mesh(new THREE.TorusGeometry(5.2,.35,6,24),white);r.rotation.x=Math.PI/2;r.position.set(x,y,z);scene.add(r)}});tag('stadium-towers');
// entrance gate
for(const s of[-1,1])solid(2,12,2,steel,s*9,49);box(20,2,2.4,M(0x17c3b2,{emissive:0x17c3b2,emissiveIntensity:.5}),0,12,49);tag('stadium-gate');
// crowd
const crowdAll=[...crowdBase,...crowdUp.flat()];
// WALK-IN STADIUM: lower-tier fans sit on the actual tread of their row; none stand in vomitory cuts or aisles
const CROWD_CUT=new Set();crowdBase.forEach((p,i)=>{const k=SL.kOf(p[0],p[2]),tn=SL.tnorm(SL.tOf(p[0],p[2],k));if(k<0||k>=SL.KTOP)return;
 if(SL.inRanges(tn,SL.AISLES)||(SL.inRanges(tn,SL.FV_R)&&k<SL.KPF)||(SL.inRanges(tn,SL.MV_R)&&k>=SL.KMV0&&k<SL.KPM)){CROWD_CUT.add(i);return}p[1]=SL.rowY(SL.rowIdx(k))+.45});
const crowd=new THREE.InstancedMesh(new THREE.BoxGeometry(.55,.9,.55),new THREE.MeshStandardMaterial({roughness:.9}),crowdAll.length);
{const cols=[0xffffff,0x17c3b2,0xf6f2ea,0x0d1b2a,0xffc857,0x17c3b2],cc=new THREE.Color();crowdAll.forEach((p,i)=>crowd.setColorAt(i,cc.setHex(cols[i%cols.length])))}
scene.add(crowd);tag('crowd');crowd.name='crowd';
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const orders=[shuffle(crowdBase.map((_,i)=>i)),...crowdUp.map((u,L)=>{const off=crowdBase.length+crowdUp.slice(0,L).reduce((a,b)=>a+b.length,0);return shuffle(u.map((_,i)=>i+off))})];
function setCrowd(fill){const o=new THREE.Object3D();crowdAll.forEach((p,i)=>{o.position.set(p[0],p[1],p[2]);o.scale.setScalar(0);o.updateMatrix();crowd.setMatrixAt(i,o.matrix)});
 orders.forEach((ord,g)=>{if(g>0&&S.seatLvl<g)return;ord.slice(0,Math.round(ord.length*fill)).forEach(i=>{if(CROWD_CUT.has(i))return;const p=crowdAll[i];o.position.set(p[0],p[1],p[2]);o.scale.setScalar(1);o.updateMatrix();crowd.setMatrixAt(i,o.matrix)})});
 crowd.instanceMatrix.needsUpdate=true}
// scoreboard
const sbC=document.createElement('canvas');sbC.width=512;sbC.height=200;const sbT=new THREE.CanvasTexture(sbC);
const sb=new THREE.Mesh(new THREE.PlaneGeometry(24,9.4),new THREE.MeshBasicMaterial({map:sbT}));sb.position.set(0,19,-44);scene.add(sb);box(25,10.4,.6,0x111522,0,19,-44.4);tag('scoreboard');sb.name='scoreboard';
function drawBoard(L){const Z=L||S.last;const g=sbC.getContext('2d');g.fillStyle='#070b16';g.fillRect(0,0,512,200);g.textAlign='center';g.fillStyle=S.screen?'#17c3b2':'#5a7d8a';g.fillRect(0,0,512,8);g.fillRect(0,192,512,8);
 g.fillStyle='#fff';g.font='700 30px Barlow, sans-serif';
 if(Z){g.fillText(S.name.slice(0,16),130,62);g.fillText(Z.opp.slice(0,16),382,62);g.font='400 92px Anton, Impact, sans-serif';g.fillStyle='#ffc857';g.fillText(`${Z.gf} – ${Z.ga}`,256,160);g.font='600 20px Barlow, sans-serif';g.fillStyle='#ccd';g.fillText(num(Z.att)+' fans',256,186)}
 else{g.font='400 54px Anton, Impact, sans-serif';g.fillText('WELCOME',256,92);g.font='700 28px Barlow, sans-serif';g.fillStyle='#ffc857';g.fillText(S.name.slice(0,26),256,140)}
 sbT.needsUpdate=true}
function refreshStadium(){SL.STATE.upper=S.seatLvl;if(typeof drawAds=='function')drawAds();upper.forEach((u,i)=>u.visible=S.seatLvl>i);roof.position.y=S.seatLvl*3.3;roofPanels.forEach(p=>p.position.y=26+S.seatLvl*3.3);setCrowd(S.last?S.last.att/S.last.cap:0);drawBoard()}

// district buildings
const glass=winTex('#5a7fa0','#ffe3a6'),warm=winTex('#e2b98d','#fff0c0'),shop=winTex('#ff7b6b','#fff4c8');
bld(10,6,7,0xffffff,18,62,warm);box(12,.6,9,M(0x17c3b2),18,6.3,62);                                  // ticket office
for(const x of[-38,-29,-20]){solid(6,3.6,5,M(0xf4f1ea),x,62);box(7,.5,6.4,M(x==-29?0x17c3b2:0xff5d5d),x,4.1,62.6)} // kiosks
bld(16,9,12,0xffffff,46,66,shop);                                                                        // team store
bld(16,44,16,0xffffff,-92,24,glass);box(17,2,17,M(0x17c3b2,{emissive:0x17c3b2,emissiveIntensity:.6}),-92,44.5,24); // marketing tower
bld(14,16,14,0xffffff,-92,-20,glass);                                                                    // sponsorship
bld(12,14,22,0xffffff,88,-8,winTex('#20304a','#ffd27a'));                                               // VIP pavilion
solid(4,3,4,M(0xffc857),84,42);                                                                          // parking booth
bld(32,9,14,0xffffff,-10,-100,warm);                                                                     // training center
{const tp=new THREE.Mesh(new THREE.PlaneGeometry(30,20),M(0x4aab55));tp.rotation.x=-Math.PI/2;tp.position.set(30,.07,-100);scene.add(tp)}
{solid(9,2,20,M(0x2a2f3d),-68,86);box(1,9,20,new THREE.MeshStandardMaterial({color:0x17c3b2,emissive:0x17c3b2,emissiveIntensity:.35}),-73,6.5,86)} // plaza stage
tag('district-buildings');
// parked cars
{const cars=[],cabs=[],cols=[0xff5d5d,0xffffff,0x2b4c7e,0xffc857,0x17c3b2,0x9aa3ad,0x222222];
 for(let r=0;r<4;r++)for(let c=0;c<8;c++){if((r*8+c)%5==3)continue;const x=88+c*4.2,z=50+r*8;cars.push([x,.75,z,2.2,1,4.2]);cabs.push([x,1.6,z+.3,2,.8,2.2])}
 const b=inst(M(0xffffff,{roughness:.4}),cars),cc=new THREE.Color();cars.forEach((_,i)=>b.setColorAt(i,cc.setHex(cols[(i*3)%cols.length])));inst(M(0x1c2430,{roughness:.2}),cabs)}
tag('parked-cars');
// palms
{const tr=[],lv=[];const zp=[[18,54],[-28,70],[46,56],[-79,24],[-80,-20],[75,-8],[84,40],[-10,-88],[-58,86],[0,10],[0,110],[0,122],[8,121]];
 const addPalm=(x,z)=>{if(blocked(x,z,3)||zp.some(p=>Math.hypot(p[0]-x,p[1]-z)<9))return;tr.push([x,4.5,z,.5,9,.5]);colliders.push({x,z,hw:.4,hd:.4});for(let i=0;i<6;i++)lv.push([x,9,z,.9,.15,5,i*Math.PI/3,.35])};
 for(let a=0;a<360;a+=12){const r=a*Math.PI/180;addPalm(Math.cos(r)*82,Math.sin(r)*70)}
 for(let v=-110;v<=110;v+=22){addPalm(v,121);addPalm(v,-121);addPalm(121,v);addPalm(-121,v)}
 inst(M(0x8a6a4a),tr,new THREE.CylinderGeometry(.6,.8,1,8));
 const lg=new THREE.BoxGeometry(1,1,1);lg.translate(0,0,.5);inst(M(0x2f8a45),lv,lg)}
tag('palms');
// traffic
function makeCar(col){const g=new THREE.Group();box(2.3,.9,4.6,M(col,{roughness:.3,metalness:.4}),0,.8,0,0,g);box(2.05,.75,2.4,M(0x18202c,{roughness:.1,metalness:.6}),0,1.6,.25,0,g);
 for(const s of[-1,1]){for(const f of[-1,1]){const w=new THREE.Mesh(new THREE.CylinderGeometry(.45,.45,.35,14),M(0x111111));w.rotation.z=Math.PI/2;w.position.set(s*1.12,.45,f*1.45);g.add(w)}
  box(.5,.22,.06,new THREE.MeshBasicMaterial({color:0xfff2c0}),s*.75,.95,-2.32,0,g);box(.5,.2,.06,new THREE.MeshBasicMaterial({color:0xff2a2a}),s*.75,.95,2.32,0,g)}
 scene.add(g);return g}
const traffic=[];for(let i=0;i<9;i++){const g=makeCar([0xff5d5d,0xffffff,0x2b4c7e,0xffc857,0x17c3b2,0x222222,0x9aa3ad][i%7]);g.userData.s=i*115+Math.random()*30;g.userData.v=14+Math.random()*6;g.userData.max=48;traffic.push(g)}
tag('traffic');traffic.forEach((g,i)=>g.name='traffic-'+i);
const loopPos=s=>{s=((s%1040)+1040)%1040;const L=260,o=127;if(s<L)return[-130+s,o,0];s-=L;if(s<L)return[o,130-s,1];s-=L;if(s<L)return[130-s,-o,2];s-=L;return[-o,-130+s,3]};

// player + cart
const LEGG=new THREE.CylinderGeometry(.13,.11,.95,8),SHOEG=new THREE.BoxGeometry(.2,.12,.34),ARMG=new THREE.CylinderGeometry(.09,.08,.8,8),HANDG=new THREE.SphereGeometry(.09,8,6),TORSOG=new THREE.CylinderGeometry(.34,.26,.95,10),HEADG=new THREE.SphereGeometry(.25,14,10),HAIRG=new THREE.SphereGeometry(.265,14,8,0,Math.PI*2,0,Math.PI*.45);
const swing=(u,s)=>{if(u.rig)return;u.legs[0].rotation.x=s;u.legs[1].rotation.x=-s;if(u.arms){u.arms[0].rotation.x=-s*.8;u.arms[1].rotation.x=s*.8}};
const player=person(0x1b2540,0x1b2540,0xc98d6a,0x2a1a10),legs=player.userData.legs;box(.24,.7,.04,0xffffff,0,1.62,-.3,0,player);box(.08,.55,.05,0xff5d5d,0,1.6,-.33,0,player);
scene.add(player);player.position.set(0,0,112);tag('player');player.name='player';player.userData.role='player';
const cart=new THREE.Group();box(2.2,.8,3.6,0xf4f1ea,0,.8,0,0,cart);box(2,.9,.6,0x17c3b2,0,1.5,.5,0,cart);box(2.3,.12,2.6,0x17c3b2,0,2.6,.2,0,cart);
for(const s of[-1,1])for(const f of[-1,1]){box(.1,1.4,.1,0xcccccc,s*1.05,1.9,f*1.1,0,cart);const w=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.3,12),M(0x1a1a1a));w.rotation.z=Math.PI/2;w.position.set(s*1.15,.42,f*1.25);cart.add(w)}
cart.position.set(8,0,114);scene.add(cart);cart.userData.max=30;tag('cart');cart.name='cart';

/* ---------- areas ---------- */
const FMT={};
const sl=(k,label,v,min,max,step,f,hint)=>(FMT[k]=f,`<div class="ctl"><div class="row"><span>${label}</span><b id="o-${k}">${f(v)}</b></div><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${label}">${hint?`<small>${hint}</small>`:''}</div>`);
const acts=l=>`<div class="acts">${l.map(([a,t,n,dis,c])=>`<button class="act ${c||''}" data-a="${a}" ${dis?'disabled':''}>${t}<small>${n}</small></button>`).join('')}</div>`;
const stats=l=>`<div class="stats">${l.map(([a,b])=>`<div class="st"><small>${a}</small><b>${b}</b></div>`).join('')}</div>`;
const nx=()=>S.next;
const AREAS=[
{id:'stadium',name:'Stadium & pitch',cat:'Facility',x:0,z:10,ly:34,
 blurb:'The silver bowl. Seats, grass, roof and screens decide how many fans fit and how well the team plays at home.',
 ui:()=>stats([['Capacity',num(S.cap)],['Pitch',['Basic','Hybrid','Pro','Elite'][S.pitchLvl]],['Roof',S.roof?'Closed':'Open']])+acts([
  ['seats',`Build upper tier ${Math.min(S.seatLvl+1,3)}`,S.seatLvl<3?'$8.00M · +6,000 seats':'Fully expanded',S.seatLvl>=3],
  ['pitch','Re-lay the pitch',S.pitchLvl<3?'$2.00M · better team, happier fans':'Elite grade',S.pitchLvl>=3],
  ['screen','360° video scoreboard',S.screen?'Installed':'$3.00M · +3% demand, +5 fan rating',S.screen],
  ['roof',S.roof?'Open the roof':'Close the roof','Free · needed for concerts'],
  ['concert','Host a concert',S.match-S.concertAt<5?`Next one after match ${S.concertAt+5}`:S.roof?'$600K to stage · big payday, wears the pitch':'Close the roof first',!S.roof||S.match-S.concertAt<5],
  ['play',`Play match ${Math.min(S.match+1,SEASON)} of ${SEASON}`,'Kick off with your current setup',false,'big']]),
 act:{seats(){if(pay(8e6)){S.seatLvl++;S.cap+=6000;refreshStadium();toast('Upper tier built. +6,000 seats.')}},pitch(){if(pay(2e6)){S.pitchLvl++;S.team+=2}},
  screen(){if(pay(3e6)){S.screen=true;S.hype=clamp(S.hype+5,0,100);drawBoard()}},roof(){S.roof=!S.roof},
  concert(){if(pay(6e5)){const g=Math.round((1.2e6+Math.random()*1.8e6+S.hype*15e3)/1e3)*1e3;S.cash+=g;S.concertAt=S.match;S.pitchLvl>0&&Math.random()<.4?(S.team-=1):0;toast(`Sold-out concert. Gross ${money(g)}.`)}},play(){closeAll();playMatch()}},
 fc:r=>`Forecast: <b>${num(r.att)}</b> of ${num(r.cap)} seats filled (${Math.round(r.att/r.cap*100)}%), net <b>${money(r.net)}</b> per match.`},
{id:'tickets',name:'Ticket office',cat:'Revenue',x:18,z:54,ly:12,
 blurb:'Set the price for the next match. Cheap seats fill the bowl. Expensive seats earn more per fan but anger them above $65.',
 ui:()=>sl('ticket','Ticket price',S.ticket,10,120,1,v=>'$'+v,'Family day knocks 20% off and brings 10% more fans.')+acts([['family',S.family?'Family day is ON':'Turn on family day','20% off every ticket',false,S.family?'on':'']]),
 set:{ticket:v=>S.ticket=v},act:{family(){S.family=!S.family}},
 fc:r=>`Forecast: <b>${num(r.att)}</b> fans · <b>${money(r.rev.Tickets)}</b> in tickets.`},
{id:'food',name:'Concessions',cat:'Revenue',x:-28,z:70,ly:9,
 blurb:'Food and drink. Too few kiosks means long queues and lost sales. A better menu makes fans buy more.',
 ui:()=>stats([['Kiosks',S.kiosks],['Menu',['Basic','Street food','Chef menu'][S.tier]],['Queue loss',sim(false).queue+'%']])+sl('food','Average item price',S.food,4,20,.5,v=>'$'+v.toFixed(2))+acts([
  ['kiosk','Open another kiosk',S.kiosks<40?'$300K · serves 1,500 items':'Maximum reached',S.kiosks>=40],
  ['tier1','Local street food menu',S.tier>=1?'Serving now':'$400K · more fans buy',S.tier>=1,S.tier>=1?'on':''],
  ['tier2','Celebrity chef menu',S.tier>=2?'Serving now':'$900K · premium spend',S.tier>=2,S.tier>=2?'on':'']]),
 set:{food:v=>S.food=v},act:{kiosk(){if(pay(3e5))S.kiosks++},tier1(){if(pay(4e5))S.tier=1},tier2(){if(pay(9e5))S.tier=2}},
 fc:r=>`Forecast: <b>${money(r.rev['Food & drink'])}</b> food & drink · ${r.queue}% of hungry fans give up in the queue.`},
{id:'store',name:'Team store',cat:'Revenue',x:46,z:56,ly:14,
 blurb:'Jerseys, scarves and souvenirs. A fresh kit sells fast for six matches. The online shop earns even when fans stay home.',
 ui:()=>sl('jersey','Jersey price',S.jersey,40,160,5,v=>'$'+v)+acts([
  ['kit','Launch a new kit',S.kit>0?`Selling hot · ${S.kit} matches left`:'$1.20M · +70% store sales',S.kit>0,S.kit>0?'on':''],
  ['online','Open the online shop',S.online?'Live':'$500K · sales every match',S.online,S.online?'on':'']]),
 set:{jersey:v=>S.jersey=v},act:{kit(){if(pay(12e5))S.kit=6},online(){if(pay(5e5))S.online=true}},
 fc:r=>`Forecast: <b>${money(r.rev['Team store'])}</b> store sales.`},
{id:'mkt',name:'Marketing tower',cat:'Marketing',x:-79,z:24,ly:50,
 blurb:'Book campaigns for the next match. Each one runs once.',
 ui:()=>stats([['Fan rating',Math.round(S.hype)+'/100'],['Booked',Object.values(nx()).filter(Boolean).length-(nx().event?1:0)],['Next match',S.match+1]])+acts([
  ['social','Social media blitz',nx().social?'Booked':'$150K · +3 fan rating',nx().social,nx().social?'on':''],
  ['bill','City billboards',nx().bill?'Booked':'$400K · +12% ticket demand',nx().bill,nx().bill?'on':''],
  ['clinic','Kids football clinic',nx().clinic?'Booked':'$100K · +2 fan rating',nx().clinic,nx().clinic?'on':''],
  ['influ','Influencer collab',nx().influ?'Booked':'$250K · could go viral or flop',nx().influ,nx().influ?'on':'']]),
 act:{social(){if(pay(15e4))nx().social=1},bill(){if(pay(4e5))nx().bill=1},clinic(){if(pay(1e5))nx().clinic=1},influ(){if(pay(25e4))nx().influ=1}},
 fc:r=>`Forecast with bookings: <b>${num(r.att)}</b> fans.`},
{id:'spons',name:'Sponsorship office',cat:'Marketing',x:-80,z:-20,ly:22,
 blurb:'Pick the shirt sponsor. Big money can cost you fan love. New offers arrive every five matches.',
 ui:()=>stats([['Sponsor',S.sponsor?esc(S.sponsor.name):'None'],['Pays',S.sponsor?money(S.sponsor.pay)+'/match':'$0'],['Fan effect',S.sponsor?(S.sponsor.hype>0?'+':'')+S.sponsor.hype:'0']])+acts(S.offers.map((o,i)=>['s'+i,esc(o.name),`${money(o.pay)}/match · fans ${o.hype>0?'+':''}${o.hype} · ${esc(o.why)}`,S.sponsor&&S.sponsor.name==o.name,S.sponsor&&S.sponsor.name==o.name?'on':''])),
 act:{s0(){sign(0)},s1(){sign(1)},s2(){sign(2)}},
 fc:r=>`Forecast: <b>${money(r.rev.Sponsor)}</b> sponsor money per match.`},
{id:'vip',name:'VIP suites',cat:'Revenue',x:75,z:-8,ly:20,
 blurb:'Corporate boxes. Few seats, huge prices. Charge too much and boxes sit empty.',
 ui:()=>stats([['Suites',S.suites],['Filled',Math.round(sim(false).occ*100)+'%'],['Revenue',money(sim(false).rev['VIP suites'])]])+sl('suite','Price per suite, per match',S.suitePrice,1000,12000,250,v=>'$'+num(v))+acts([['inside','Go inside the suites','Walk into the VIP boxes',false],['build','Build a new suite',S.suites<40?'$750K':'Maximum reached',S.suites>=40]]),
 set:{suite:v=>S.suitePrice=v},act:{inside(){closeAll();interiors.enter('suites')},build(){if(pay(75e4))S.suites++}},
 fc:r=>`Forecast: <b>${money(r.rev['VIP suites'])}</b> from suites.`},
{id:'park',name:'Parking & transit',cat:'Operations',x:84,z:38,ly:10,
 blurb:'Parking fees add up, but pricey parking keeps fans home. Shuttle buses soften the hit.',
 ui:()=>sl('park','Parking fee',S.park,0,50,1,v=>'$'+v)+acts([['shuttle','Metro shuttle buses',S.shuttle?'Running':'$600K · fans mind parking prices less',S.shuttle,S.shuttle?'on':'']]),
 set:{park:v=>S.park=v},act:{shuttle(){if(pay(6e5))S.shuttle=true}},
 fc:r=>`Forecast: <b>${money(r.rev.Parking)}</b> parking · <b>${num(r.att)}</b> fans.`},
{id:'train',name:'Training center',cat:'Team',x:-10,z:-88,ly:15,
 blurb:'Wages buy a better squad over time. A star signing lifts the team and the fans right away.',
 ui:()=>stats([['Team rating',Math.round(S.team)],['Wage bill',money(WAGE[S.wage])],['Stars',S.stars]])+acts([
  ...['Academy kids','Solid pros','Contenders','Galácticos'].map((n,i)=>['w'+i,n,money(WAGE[i])+' per match',false,S.wage==i?'on':'']),
  ['star','Sign a star player',S.stars<3?'$10.0M · +team, +8 fan rating':'Squad is full of stars',S.stars>=3]]),
 act:{w0(){S.wage=0},w1(){S.wage=1},w2(){S.wage=2},w3(){S.wage=3},star(){if(pay(1e7)){S.stars++;S.team+=6;S.hype=clamp(S.hype+8,0,100);toast('Star signed. The city goes wild.')}}},
 fc:()=>`Team drifts toward rating <b>${[48,58,68,78][S.wage]+S.stars*5+S.pitchLvl*2}</b> at this wage level.`},
{id:'plaza',name:'Fan plaza',cat:'Marketing',x:-58,z:86,ly:14,
 blurb:'Pick one pre-match event for the next match. It pulls fans in early and sells more food.',
 ui:()=>acts(EV.slice(1).map((e,i)=>['e'+(i+1),e[0],nx().event==i+1?'Booked':`${money(e[1])} · +${e[2]*100}% fans`,nx().event>0,nx().event==i+1?'on':''])),
 act:{e1(){ev(1)},e2(){ev(2)},e3(){ev(3)}},
 fc:r=>`Forecast: <b>${num(r.att)}</b> fans.`}];
function sign(i){const o=S.offers[i];S.sponsor={...o};toast(o.name+' signed.')}
function ev(i){if(pay(EV[i][1]))S.next.event=i}

/* ---------- labels and markers ---------- */
const markers=[];
function makeLabel(a){const c=document.createElement('canvas');c.width=512;c.height=128;const g=c.getContext('2d');g.fillStyle='rgba(12,14,28,.82)';g.beginPath();g.roundRect?g.roundRect(8,20,496,88,22):g.rect(8,20,496,88);g.fill();
 g.fillStyle='#ffc857';g.font='700 26px Barlow, sans-serif';g.textAlign='center';g.fillText(a.cat.toUpperCase(),256,54);g.fillStyle='#fff';g.font='400 40px Anton, Impact, sans-serif';g.fillText(a.name,256,96);
 const lt=new THREE.CanvasTexture(c);lt.encoding=THREE.sRGBEncoding;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:lt,depthTest:false,transparent:true,toneMapped:false}));s.scale.set(18,4.5,1);s.position.set(a.x,a.ly,a.z);s.renderOrder=10;scene.add(s);a.label=s}
AREAS.forEach(a=>{const beam=new THREE.Mesh(new THREE.CylinderGeometry(2.4,2.4,30,24,1,true),new THREE.MeshBasicMaterial({color:0xffc857,transparent:true,opacity:.22,depthWrite:false,side:THREE.DoubleSide}));
 beam.position.set(a.x,15,a.z);scene.add(beam);const ring=new THREE.Mesh(new THREE.RingGeometry(2.4,3.1,32),new THREE.MeshBasicMaterial({color:0xffc857}));ring.rotation.x=-Math.PI/2;ring.position.set(a.x,.1,a.z);scene.add(ring);beam.userData.ring=ring;markers.push(beam)});
tag('area-markers');
(document.fonts?document.fonts.ready:Promise.resolve()).then(()=>{AREAS.forEach(makeLabel);drawBoard()
;tag('area-labels')});

/* ---------- movement ---------- */
function blocked(x,z,r){if(Math.abs(x)>145||Math.abs(z)>145)return true;
 for(const c of colliders)if(Math.abs(x-c.x)<c.hw+r&&Math.abs(z-c.z)<c.hd+r)return true;
 const e=(a,b,k)=>Math.abs(a/(RX0+k*18))**NP+Math.abs(b/(RZ0+k*15))**NP;
 if(e(x,z,-.05)>1&&e(x,z,1.2)<1){const t=Math.atan2(Math.sign(z)*Math.abs(z/(RZ0+9))**(NP/2),Math.sign(x)*Math.abs(x/(RX0+11))**(NP/2));if(!inGap(t))return true}
 return false}
// WALK-IN STADIUM: on foot (outside rooms) the bowl is no longer a solid ring. Legacy colliders still apply outside the
// facade; inside the bowl band the layout's air columns decide (floors, risers > STEP need a jump, ceilings, props).
const TOWER_C=colliders.filter(c=>c.hw===5&&c.hd===5);
function blockedFoot(x,z,y,tol){if(Math.abs(x)>145||Math.abs(z)>145)return true;
 const inside=SL.kOf(x,z)<SL.KOUT;
 if(y<6)for(const c of colliders){if(inside&&TOWER_C.includes(c))continue;if(Math.abs(x-c.x)<c.hw+SL.RAD&&Math.abs(z-c.z)<c.hd+SL.RAD)return true}
 return SL.bodyBlocked(x,z,y,tol)}
let STUCK=0;const JUMP_V=6.35,GRAV=20; // jump apex ~1.01 m: clears the .875 m pitch wall and one .525 m row riser (two rows = 1.05 m, out of reach) (was 6.4 / ~1.02 m)
const keys={};let camYaw=0,camPitch=0,mvYaw=0,vy=0,gy=0,air=false,mdrag=null;let yaw=0,spd=0,driving=false,veh=null,near=null,drone=true,fly=0,cine=0;
function toggleCam(){drone=!drone;$('#bCam').textContent=drone?'Back to player (V)':'Drone view (V)'}
const open=()=>document.querySelector('.modal.on');
function closeAll(){document.querySelectorAll('.modal.on').forEach(m=>{if(m.id!=='intro')m.classList.remove('on')})}
/* build 4: press E near a district fan to talk: they stop, face the owner and react (selfie, wave, cheer, nod) */
function talkFan(){if(driving||interiors.active||live)return null;let b=null,bd=2.2;for(const f of fans){if(!f.visible)continue;const d=Math.hypot(f.position.x-player.position.x,f.position.z-player.position.z);if(d<bd&&Math.abs(player.position.y)<1){bd=d;b=f}}return b}
function talkTo(f){const u=f.userData,e=NPCR.archetype('fan');if(!e)return;u.talk=1e9;u.lk=0;const g=n=>{const r=u.rig;if(r&&r.T&&r.T.clips[n])r.play(n,n==='selfie'?2.4:1.5,.15)};g('nod');
 DLG.open({entry:e,vars:DLG.clubVars(state()),anchor:()=>f.position,onReact:rc=>{if(rc==='leave'){u.talk=0;u.tg=null;return}g(rc==='serve'?'nod':rc)},onAction:a=>{if(a&&a.panel)openPanel(a.panel)},onClose:()=>{if(u.talk>0)u.talk=.8}});bus.emit('npcTalk',{role:'fan'})}
function interact(){if(open())return;if(SIT.on){standUp();return}if(near)openArea(near);else if(!driving&&!interiors.active&&MODS['stadium-interior']&&MODS['stadium-interior'].interact(player.position))return;else if(!driving){const st=interiors.prompt(player)?null:nearSeat();if(st)sitDown(st);else if(!interiors.active&&talkFan())talkTo(talkFan());else interiors.interact(player)}}
// SIT (user request 2026-12-16): sit on chairs, sofas, benches and a few stand seats. Data-driven: each interior returns
// seats:[{id,x,y(seat top),z,yaw(facing, player convention),floor}], the world list = plaza benches (same placement rule as
// world.js) + a handful of reachable stand seats from world.seats. Area management and room triggers keep E first.
const SIT={on:false,state:'',seat:null,from:null,t:0,room:null,world:null};
function worldSeats(){if(SIT.world)return SIT.world;const L=[];
 let NB=0;for(let a=5;a<360;a+=15){const r=a*Math.PI/180,x=Math.cos(r)*92,z=Math.sin(r)*84;if(AREAS.some(q=>Math.hypot(q.x-x,q.z-z)<10)||Math.abs(x)<14&&z>0)continue;const yw=Math.atan2(x,z),nb=++NB,o=nb%2?.8:1.45;L.push({id:'bench-'+a,x:x-Math.cos(yw)*o,y:.58,z:z+Math.sin(yw)*o,yaw:yw+Math.PI,floor:0})}   // bench model origin is at one end; seat centre 1.45 u along it (0.8 on the benches world.js gives a bin at 2.2 u)
 const W=MODS.world,ws=W&&W.seats,st=(W&&W.seatStride)||5;
 // WALK-IN STADIUM: every lower-bowl seat is sittable (the owner can now reach all of them); grid-indexed for nearSeat
 if(ws&&ws.length){SIT.grid=new Map();for(let i=0;i<ws.length;i+=st){const x=ws[i],y=ws[i+1],z=ws[i+2],q={id:'stand-'+(i/st),x,y,z,yaw:Math.atan2(x,z),floor:y-.45,tier:ws[i+4]};L.push(q);
  const kk=Math.floor(x/3)*4096+Math.floor(z/3);let a=SIT.grid.get(kk);if(!a)SIT.grid.set(kk,a=[]);a.push(q)}}
 if(W&&W.seats)SIT.world=L;return L}
function seatsHere(){return interiors.active?(interiors.active.seats||[]):worldSeats()}
function nearSeat(){if(SIT.on||driving||live)return null;let b=null,bd=2.1;let list=seatsHere();
 if(!interiors.active&&SIT.grid){const px=player.position.x,pz=player.position.z,gx=Math.floor(px/3),gz=Math.floor(pz/3);list=list.filter(q=>!/^stand/.test(q.id));for(let a=-1;a<=1;a++)for(let c=-1;c<=1;c++){const g=SIT.grid.get((gx+a)*4096+gz+c);if(g)for(const q of g)if(Math.abs(q.floor-player.position.y)<.3&&!(q.tier>S.seatLvl))list.push(q)}}
 for(const q of list){const d=Math.hypot(q.x-player.position.x,q.z-player.position.z);if(d<bd&&Math.abs((q.floor??0)-player.position.y)<1.6){bd=d;b=q}}return b}
function sitDown(q){if(SIT.on||air)return;SIT.on=true;SIT.state='enter';SIT.seat=q;SIT.t=1.1;SIT.from=player.position.clone();SIT.room=interiors.active&&interiors.active.id;
 player.position.set(q.x,q.floor??player.position.y,q.z);yaw=mvYaw=q.yaw;spd=0;bus.emit('playerSit',{seat:q})}
function standUp(instant){if(!SIT.on||SIT.state==='exit')return;SIT.state='exit';SIT.t=instant?0:.95;bus.emit('playerStand',{instant:!!instant});if(instant)updSit(0)}
function updSit(dt){if(!SIT.on)return;if(live||(interiors.active&&interiors.active.id)!==SIT.room){if(SIT.state!=='exit'){SIT.state='exit';bus.emit('playerStand',{instant:true})}SIT.t=0}
 SIT.t-=dt;if(SIT.state==='enter'&&SIT.t<=0)SIT.state='seated';
 if(SIT.state==='exit'&&SIT.t<=0){if(SIT.from&&!live&&(interiors.active&&interiors.active.id)===SIT.room){const q=SIT.seat,fx=-Math.sin(q.yaw),fz=-Math.cos(q.yaw),cx=q.x+fx*1.15,cz=q.z+fz*1.15,blk=interiors.active?interiors.blocked:blocked;
  if(interiors.active){if(!blk(cx,cz,.6))player.position.set(cx,SIT.from.y,cz);else player.position.copy(SIT.from)}
  else{const fy=/^stand/.test(q.id)?SL.floorAt(q.x+fx*.45,q.z+fz*.45,SIT.from.y+.05):null;if(fy!==null&&Math.abs(fy-SIT.from.y)<.05&&!blockedFoot(q.x+fx*.45,q.z+fz*.45,fy,.05))player.position.set(q.x+fx*.45,fy,q.z+fz*.45);else if(!/^stand/.test(q.id)&&!blockedFoot(cx,cz,SIT.from.y,SL.STEP))player.position.set(cx,SIT.from.y,cz);else player.position.copy(SIT.from)}}SIT.on=false;SIT.state='';SIT.seat=null;bus.emit('playerStood',{})}}
function nearVeh(){let b=null,bd=4.5;[cart,...traffic].forEach(v=>{const d=Math.hypot(v.position.x-player.position.x,v.position.z-player.position.z);if(d<bd){bd=d;b=v}});return b}
function toggleCart(){if(open()||live||interiors.active||SIT.on)return;
 if(driving){const rx=veh.position.x+Math.cos(yaw)*2.8,rz=veh.position.z-Math.sin(yaw)*2.8;if(blocked(rx,rz,.6)){toast('No room to get out here.');return}
  driving=false;player.visible=true;player.position.set(rx,0,rz);spd=0;camYaw=yaw;air=false;vy=0;bus.emit('vehicleExit',{})}
 else{const v=nearVeh();if(!v)return;if(v!==cart&&!v.userData.stolen){v.userData.stolen=true;toast('Club car borrowed. Owner privileges.')}driving=true;veh=v;player.visible=false;yaw=v.rotation.y;spd=0;bus.emit('vehicleEnter',{vehicle:v,isCart:v===cart})}}
addEventListener('keydown',e=>{if(e.target.tagName==='INPUT'&&e.target.type==='text')return;const k=e.code;
 if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(k)&&!open())e.preventDefault();
 if(k==='Escape'){closeAll();return}if(open()||live||cine>0)return;if(k==='KeyP')openPhone();keys[k]=true;
 if(k==='KeyV'&&!interiors.active)toggleCam();if(k==='KeyE')interact();if(k==='KeyF')toggleCart();if(k==='KeyM')openMap();if(k==='KeyN')playMatch();const SIM=MODS['stadium-interior'];if(/^Digit[1-7]$/.test(k)&&SIM&&!driving&&!interiors.active&&SIM.inCar(player.position))SIM.select(+k.slice(5)-1,player.position);
 if(k==='Space'&&!driving&&!air&&!SIT.on&&!interiors.busy()&&!(SIM&&SIM.inCar(player.position)&&SIM.state&&SIM.state.state==='moving')){air=true;vy=interiors.active?6.4:JUMP_V;gy=player.position.y;bus.emit('playerJump',{})}});
// CONTROLS: drag on the 3D view to turn the camera
// MOVIE PASS: drag fling inertia (coasts ~0.16 s) + auto-recenter held off for 0.8 s after a drag, then eased back in
let camYawVel=0,lastDragT=-9,dragHist=[];const ss01=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
addEventListener('pointerdown',e=>{if(e.target.tagName==='CANVAS'&&!open()&&e.button===0){mdrag={x:e.clientX,y:e.clientY};camYawVel=0;dragHist=[]}});
addEventListener('pointermove',e=>{if(!mdrag)return;const d=-(e.clientX-mdrag.x)*.006;camYaw+=d;camPitch=clamp(camPitch+(e.clientY-mdrag.y)*.005,-.35,1.1);mdrag.x=e.clientX;mdrag.y=e.clientY;const n=performance.now();dragHist.push([n,d]);while(dragHist.length&&n-dragHist[0][0]>90)dragHist.shift()});
['pointerup','pointercancel','blur'].forEach(t=>addEventListener(t,()=>{if(mdrag){const n=performance.now(),h=dragHist.filter(q=>n-q[0]<90),rm=matchMedia('(prefers-reduced-motion: reduce)').matches;camYawVel=rm||h.length<2?0:clamp(h.reduce((a,q)=>a+q[1],0)/Math.max(.016,(n-h[0][0])/1000),-6,6);lastDragT=clock.now()/1000}mdrag=null}));
addEventListener('keyup',e=>keys[e.code]=false);addEventListener('blur',()=>{for(const k in keys)keys[k]=false});
document.querySelectorAll('#pad [data-key]').forEach(b=>{const k=b.dataset.key,on=v=>e=>{e.preventDefault();keys[k]=v};b.addEventListener('pointerdown',on(true));['pointerup','pointerleave','pointercancel'].forEach(t=>b.addEventListener(t,on(false)))});
$('#tE').onclick=interact;$('#tF').onclick=toggleCart;

// WALK-IN STADIUM: gravity, landing, smooth step-ups (stairs), falling off row edges, riding the lift car
/* STAIR-SAFE MOVEMENT: body test also at the height the feet step to (stairs under a slab edge) */
function footFree(p,x,z,tol){if(blockedFoot(x,z,p.y,tol))return false;if(air)return true;
 const f=SL.floorAt(x,z,p.y+tol);return !(f!==null&&f>p.y+.01&&blockedFoot(x,z,f,tol))}
function footVertical(dt){const p=player.position,SIM=MODS['stadium-interior'];
 if(SIM&&!air&&SIM.inCar(p)&&SIM.state){p.y=SIM.state.y;return}
 const fl=SL.floorAt(p.x,p.z,p.y+(air?.02:SL.STEP));
 if(fl===null){const L=SL.columns(p.x,p.z),up=L.find(iv=>iv[0]>=p.y-.01&&iv[1]-iv[0]>1);if(up)p.y=up[0];air=false;vy=0;return}
 if(air){vy-=GRAV*dt;const ny=p.y+vy*dt,ceil=SL.ceilingAt(p.x,p.z,Math.max(fl,p.y));if(vy>0&&ny+1.8>ceil){vy=0}else p.y=ny;
  if(p.y<=fl){p.y=fl;air=false;vy=0;bus.emit('playerLand',{})}return}
 if(fl<p.y-.02&&p.y-fl>SL.STEP+.02){air=true;vy=0;return}            // walked off an edge (row, stair side, upper concourse)
 const d=fl-p.y;p.y=(d>0||Math.abs(d)<.004)?fl:p.y+d*Math.min(1,dt*18)} // step UP snaps (no lag -> running up stairs never stalls)
/* ---------- panels ---------- */
let cur=null;
function openArea(a){cur=a;renderPanel();$('#panel').classList.add('on');bus.emit('panel',{id:a.id})}
function renderPanel(){const a=cur;$('#pbody').innerHTML=`<span class="tag">${a.cat}</span><h2>${a.name}</h2><p class="blurb">${a.blurb}</p>${a.ui()}<div class="fc" id="fc">${a.fc(sim(false))}</div>`}
$('#pbody').addEventListener('input',e=>{const k=e.target.dataset.k;if(!k||!cur.set)return;const v=+e.target.value;cur.set[k](v);$('#o-'+k).textContent=FMT[k](v);$('#fc').innerHTML=cur.fc(sim(false));hud();save()});
$('#pbody').addEventListener('change',e=>{if(e.target.dataset.k){renderPanel()}});
$('#pbody').addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b||b.disabled)return;cur.act[b.dataset.a]();if($('#panel').classList.contains('on'))renderPanel();hud();save()});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=closeAll);
const MAP_ROOMS=[['owner-office',"Owner's office",'Go inside'],['locker-room','Locker room','Go inside'],['media-center','Media center','Go inside'],['suites','VIP suites','Go inside'],['lift','Elevator','Nearest glass lift'],['esc','Escalators','Nearest escalator']];
function openMap(){if(open())return;$('#mlist').innerHTML=MAP_ROOMS.map(r=>`<button class="act" data-room="${r[0]}">${r[1]}<small>${r[2]}</small></button>`).join('')+AREAS.map((a,i)=>`<button class="act" data-go="${i}">${a.name}<small>${a.cat}</small></button>`).join('');$('#map').classList.add('on')}
$('#mlist').addEventListener('click',e=>{const rb=e.target.closest('[data-room]');if(rb){const id=rb.dataset.room;interiors.exitNow();if(driving)toggleCart();driving=false;player.visible=true;closeAll();const pp=player.position;
  if(id==='lift'){const L=SL.LIFTS.slice().sort((a,b)=>Math.hypot(a.cx-pp.x,a.cz-pp.z)-Math.hypot(b.cx-pp.x,b.cz-pp.z))[0],d=L.hu+1.6;player.position.set(L.cx+L.ux*d,0,L.cz+L.uz*d);air=false;vy=0;yaw=mvYaw=camYaw=Math.atan2(L.ux,L.uz)}
  else if(id==='esc'){const E=SL.ESCS.map(e=>{const q=SL.sp(SL.tAtArc(e.sb-e.dir*1.6,e.k),SL.ESC_LANES[0][0]+.024),q2=SL.sp(SL.tAtArc(e.sb+e.dir*2,e.k),SL.ESC_LANES[0][0]+.024);return {q,q2,d:Math.hypot(q[0]-pp.x,q[1]-pp.z)}}).sort((a,b)=>a.d-b.d)[0];player.position.set(E.q[0],0,E.q[1]);air=false;vy=0;yaw=mvYaw=camYaw=Math.atan2(-(E.q2[0]-E.q[0]),-(E.q2[1]-E.q[1]))}
  else interiors.enter(id);return}
 const b=e.target.closest('[data-go]');if(!b)return;const a=AREAS[+b.dataset.go];interiors.exitNow();if(driving)toggleCart();driving=false;player.visible=true;player.position.set(a.x,0,a.z);closeAll();openArea(a)});
$('#bMap').onclick=openMap;$('#bPhone').onclick=openPhone;$('#skip').onclick=skipLive;$('#bSnd').onclick=()=>{muted=!muted;if(!muted)initAudio();if(master)master.gain.value=muted?0:1;bus.emit('sound',{on:!muted});$('#bSnd').firstChild.textContent=muted?'Sound: off':'Sound: on'};$('#bCam').onclick=()=>toggleCam();$('#mini').onclick=openMap;$('#bPlay').onclick=()=>{if(!open())playMatch()};

/* ---------- match day ---------- */
const pois=l=>{let L=Math.exp(-l),k=0,p=1;do{k++;p*=Math.random()}while(p>L);return k-1};
function playMatch(){if(live||cine>0)return;
 if(S.match>=SEASON){seasonEnd();return}
 const r=sim(true),n=S.next,opp=OPP[(S.match*7+S.season*3)%OPP.length];
 const home=S.team+4+S.pitchLvl*1.5+S.hype*.04,away=48+Math.random()*34,d=(home-away)/10;
 const gf=pois(clamp(1.35+d*.45,.25,3.5)),ga=pois(clamp(1.15-d*.45,.2,3.5));
 const notes=[];let dh=0;const add=(v,t)=>{if(v){dh+=v;notes.push(`${t} ${v>0?'+':''}${v}`)}};
 add(gf>ga?6:gf==ga?1:-5,gf>ga?'Win':gf==ga?'Draw':'Loss');
 add(r.att/r.cap>.97?2:r.att/r.cap<.6?-2:0,r.att/r.cap>.97?'Sold out':'Empty seats');
 add(r.tp>65?-2:0,'Ticket prices');add(S.food>14?-1:0,'Food prices');add(r.queue>30?-2:0,'Long food queues');
 if(S.sponsor)add(S.sponsor.hype,'Sponsor');add(n.social?3:0,'Social blitz');add(n.clinic?2:0,'Kids clinic');
 if(n.influ){const v=Math.random()<.55?7:-2;add(v,v>0?'Influencer went viral':'Influencer flopped')}
 add([0,1,2,4][n.event],'Plaza event');add(Math.round((50-S.hype)*.05),'Fans settle');
 S.hype=clamp(S.hype+dh,0,100);S.cash+=r.net;
 S.team+=([48,58,68,78][S.wage]+S.stars*5+S.pitchLvl*2-S.team)*.25;
 S.rec[gf>ga?0:gf==ga?1:2]++;S.next=NEXT();if(S.kit>0)S.kit--;S.match++;if(S.match%5==0)S.offers=offers();
 S.last={opp,gf,ga,att:r.att,cap:r.cap};save();lastResult={opp,gf,ga,dh,notes:notes.slice(),hype:S.hype,att:r.att,cap:r.cap,net:r.net,match:S.match};bus.emit('matchResult',lastResult);
 const mx=Math.max(...Object.values(r.rev),...Object.values(r.cost));
 const rows=(o,c)=>Object.entries(o).map(([k,v])=>`<div class="r"><span>${k}</span><div class="bar ${c}" style="width:${Math.max(1,v/mx*100)}%"></div><span class="v">${money(v)}</span></div>`).join('');
 $('#rbody').innerHTML=`<span class="tag">Match ${S.match} of ${SEASON} · ${gf>ga?'Win':gf==ga?'Draw':'Loss'}</span><div class="score">${esc(S.name)} <span style="white-space:nowrap">${gf} – ${ga}</span> ${esc(opp)}</div>
 <p class="blurb">${num(r.att)} fans in a ${num(r.cap)}-seat stadium (${Math.round(r.att/r.cap*100)}% full).${r.queue>30?' Food queues were brutal.':''}</p>
 <h3>Money in · ${money(r.tr)}</h3><div class="bars">${rows(r.rev,'')}</div><h3>Money out · ${money(r.tc)}</h3><div class="bars">${rows(r.cost,'c')}</div>
 <h3>Match profit</h3><div class="net ${r.net<0?'neg':''}">${money(r.net)}</div>
 <h3>Fan rating ${Math.round(S.hype)}/100 (${dh>=0?'+':''}${dh})</h3><div class="chips">${notes.map(t=>`<span>${t}</span>`).join('')}</div>
 <div class="acts"><button class="act big" data-close>${S.match>=SEASON?'Back to the district · season over':'Back to the district'}<small>${S.match>=SEASON?'Press N or Play match for your season review':'Tweak your setup before the next match'}</small></button></div>`;
 $('#rbody [data-close]').onclick=closeAll;startLive(gf,ga,opp,r)}
function seasonEnd(){const p=S.cash-S.start,sc=p/1e6*2+S.hype*.5+S.rec[0]*2,gr=sc>=80?'A':sc>=60?'B':sc>=40?'C':'D';
 $('#rbody').innerHTML=`<span class="tag">Season ${S.season} review</span><h2>Grade ${gr}</h2><p class="blurb">The board has read the numbers.</p>
 ${stats([['Record',`W${S.rec[0]} D${S.rec[1]} L${S.rec[2]}`],['Season profit',money(p)],['Fan rating',Math.round(S.hype)+'/100']])}
 <div class="acts"><button class="act big" id="bNext">Start season ${S.season+1}<small>Keep your stadium, squad and cash</small></button><button class="act" id="bNew">Sell the club<small>Start over with a new club</small></button></div>`;
 $('#bNext').onclick=()=>{S.season++;S.match=0;S.rec=[0,0,0];S.start=S.cash;S.offers=offers();save();hud();closeAll()};
 $('#bNew').onclick=()=>{closeAll();$('#intro').classList.add('on');$('#bCont').style.display='none'};$('#report').classList.add('on')}

/* ---------- HUD ---------- */
function hud(){$('#cname').textContent=S.name;$('#csub').textContent=`Season ${S.season} · Match ${Math.min(S.match+1,SEASON)} of ${SEASON} · W${S.rec[0]} D${S.rec[1]} L${S.rec[2]}`;
 $('#cash').textContent=money(S.cash);const st=clamp(Math.round(S.hype/20),0,5);$('#stars').innerHTML='★'.repeat(st)+`<i>${'★'.repeat(5-st)}</i>`;
 $('#team').textContent=`Team ${Math.round(S.team)} · Fans ${Math.round(S.hype)}/100`}
const mc=$('#mini'),mg=mc.getContext('2d');
function drawMini(){const W=mc.width,sc=W/300,P=(x,z)=>[W/2+x*sc,W/2+z*sc];mg.fillStyle='#4a5f3e';mg.fillRect(0,0,W,W);
 mg.fillStyle='#cdbb9e';mg.beginPath();mg.ellipse(W/2,W/2,112*sc,103*sc,0,0,7);mg.fill();
 mg.strokeStyle='#2c2f38';mg.lineWidth=12*sc;mg.strokeRect(W/2-130*sc,W/2-130*sc,260*sc,260*sc);
 mg.fillStyle='#c3cad4';mg.beginPath();for(let i=0;i<=64;i++){const[x,z]=sp(i/64*Math.PI*2,1.15),[a,b]=P(x,z);i?mg.lineTo(a,b):mg.moveTo(a,b)}mg.fill();
 mg.fillStyle='#4aab55';const[px,pz]=P(-35,-23);mg.fillRect(px,pz,70*sc,46*sc);
 mg.fillStyle='#8890a0';colliders.forEach(c=>{if(c.hw>1.5){const[a,b]=P(c.x-c.hw,c.z-c.hd);mg.fillRect(a,b,c.hw*2*sc,c.hd*2*sc)}});
 AREAS.forEach(a=>{const[x,y]=P(a.x,a.z);mg.fillStyle=a===near?'#fff':'#ffc857';mg.beginPath();mg.arc(x,y,4.5*sc*2,0,7);mg.fill()});
 if(mission){const a=AR(mission.steps[mission.i]),[tx,ty]=P(a.x,a.z);mg.fillStyle='#ff5d5d';mg.beginPath();mg.arc(tx,ty,9*sc*2,0,7);mg.fill()}const o=driving?veh:player,[x,y]=P(o.position.x,o.position.z);mg.save();mg.translate(x,y);mg.rotate(-yaw);mg.fillStyle='#ff5d5d';mg.strokeStyle='#fff';mg.lineWidth=2;mg.beginPath();mg.moveTo(0,-9);mg.lineTo(6,7);mg.lineTo(-6,7);mg.closePath();mg.fill();mg.stroke();mg.restore()}

/* ---------- people ---------- */
function person(shirt,shorts,skinC,hairC){const g=new THREE.Group(),sk=M(skinC),sh=M(shirt),so=M(shorts),shoe=M(0x161616);
 const leg=s=>{const p=new THREE.Group();p.position.set(s*.17,1,0);const l=new THREE.Mesh(LEGG,so);l.position.y=-.48;p.add(l);const f=new THREE.Mesh(SHOEG,shoe);f.position.set(0,-.96,-.06);p.add(f);g.add(p);return p};
 const arm=s=>{const p=new THREE.Group();p.position.set(s*.43,1.86,0);const a=new THREE.Mesh(ARMG,sh);a.position.y=-.38;p.add(a);const h=new THREE.Mesh(HANDG,sk);h.position.y=-.82;p.add(h);g.add(p);return p};
 const torso=new THREE.Mesh(TORSOG,sh);torso.position.y=1.47;torso.castShadow=true;g.add(torso);
 const head=new THREE.Mesh(HEADG,sk);head.position.y=2.2;g.add(head);const hair=new THREE.Mesh(HAIRG,M(hairC||0x2a1a10));hair.position.y=2.24;g.add(hair);
 g.userData.legs=[leg(-1),leg(1)];g.userData.arms=[arm(-1),arm(1)];scene.add(g);PEOPLE.push(g);return g}

const skins=[0xc98d6a,0x8d5a3c,0xf0c8a0,0x5a3a28,0xe0b088];
const fans=[];for(let i=0;i<32;i++){const f=person([0x17c3b2,0xffffff,0x17c3b2,0xff5d5d,0xffc857][i%5],[0x223044,0x6b7a8f,0x1b2540][i%3],skins[i%5],[0x2a1a10,0x111111,0x8a5a2a,0xd8b070][i%4]);let x,z,n=0;do{const a=Math.random()*6.28,r=60+Math.random()*45;x=Math.cos(a)*r;z=Math.sin(a)*r*.9}while(blocked(x,z,1)&&n++<50);f.position.set(x,0,z);f.userData.v=1.8+Math.random()*1.4;fans.push(f)}
tag('fans');fans.forEach(f=>f.userData.role='fan');
// fix loop 2 (visual N2): roam fans never cross the bowl (segment vs |x|<48,|z|<36), are hidden during live play, and
// in clean views (capture, photo, scripted shots) fans within 6 u of the lens are culled so nobody walks through the frame
function crossesBowl(x0,z0,x1,z1){let t0=0,t1=1;const d=[x1-x0,z1-z0],o=[x0,z0],h=[48,36];for(let k=0;k<2;k++){if(Math.abs(d[k])<1e-6){if(Math.abs(o[k])>h[k])return false;continue}let a=(-h[k]-o[k])/d[k],b=(h[k]-o[k])/d[k];if(a>b)[a,b]=[b,a];t0=Math.max(t0,a);t1=Math.min(t1,b);if(t0>t1)return false}return true}
function updNPC(dt,t){const clean=cleanView();fans.forEach(f=>{const u=f.userData;
 if(live){f.visible=false;return}f.visible=!(clean&&Math.hypot(cam.position.x-f.position.x,cam.position.z-f.position.z)<6&&Math.abs(cam.position.y-1)<5);
 {const ex=player.position.x-f.position.x,ez=player.position.z-f.position.z,pd=Math.hypot(ex,ez);   // build 4: people stop and look at the owner, and while talking
  if(u.talk>0||(!driving&&pd<2.6&&Math.abs(spd)<.5&&Math.abs(player.position.y)<1&&(u.lk=(u.lk||0)+dt)<3.5)){if(u.talk>0)u.talk-=dt;const w=Math.atan2(-ex,-ez);f.rotation.y+=Math.atan2(Math.sin(w-f.rotation.y),Math.cos(w-f.rotation.y))*Math.min(1,dt*5);swing(u,0);return}
  if(pd>4)u.lk=0}
 if(!u.tg||Math.hypot(u.tg[0]-f.position.x,u.tg[1]-f.position.z)<1){for(let k=0;k<10;k++){const a=Math.random()*6.28,r=58+Math.random()*48;u.tg=[Math.cos(a)*r,Math.sin(a)*r*.9];if(!crossesBowl(f.position.x,f.position.z,u.tg[0],u.tg[1]))break}if(crossesBowl(f.position.x,f.position.z,u.tg[0],u.tg[1])){const a=Math.atan2(f.position.z/.9,f.position.x),r=58+Math.random()*48;u.tg=[Math.cos(a)*r,Math.sin(a)*r*.9]}}
 let dx=u.tg[0]-f.position.x,dz=u.tg[1]-f.position.z,d=Math.hypot(dx,dz)||1,v=u.v;
 if(driving){const ex=f.position.x-veh.position.x,ez=f.position.z-veh.position.z,ed=Math.hypot(ex,ez);if(ed<7&&Math.abs(spd)>4){dx=ex;dz=ez;d=ed||1;v=9;u.tg=null}}
 const nx=f.position.x+dx/d*v*dt,nz=f.position.z+dz/d*v*dt;if(blocked(nx,nz,.5)){u.tg=null;return}
 f.position.x=nx;f.position.z=nz;f.rotation.y=Math.atan2(-dx,-dz);const s=Math.sin(t*v*4+f.id)*.5;swing(u,s)})}

/* ---------- sound ---------- */
let AC=null,master,crowdG,engG,engO,muted=true,cBase=.015;
function initAudio(){if(AC)return;try{AC=new (window.AudioContext||window.webkitAudioContext)();master=AC.createGain();master.connect(AC.destination);
 const buf=AC.createBuffer(1,AC.sampleRate*2,AC.sampleRate),d=buf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
 const src=AC.createBufferSource();src.buffer=buf;src.loop=true;const f=AC.createBiquadFilter();f.type='bandpass';f.frequency.value=800;f.Q.value=.5;crowdG=AC.createGain();crowdG.gain.value=0;src.connect(f);f.connect(crowdG);crowdG.connect(master);src.start();
 engO=AC.createOscillator();engO.type='sawtooth';const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=500;engG=AC.createGain();engG.gain.value=0;engO.connect(lp);lp.connect(engG);engG.connect(master);engO.start()}catch(e){AC=null}}
function crowdTo(v){cBase=v;if(AC){crowdG.gain.cancelScheduledValues(AC.currentTime);crowdG.gain.setTargetAtTime(v,AC.currentTime,.4)}}
function cheer(){if(!AC)return;const n=AC.currentTime;crowdG.gain.cancelScheduledValues(n);crowdG.gain.setTargetAtTime(.45,n,.15);crowdG.gain.setTargetAtTime(cBase,n+2.5,.8)}
function groan(){if(!AC)return;const n=AC.currentTime;crowdG.gain.cancelScheduledValues(n);crowdG.gain.setTargetAtTime(.03,n,.2);crowdG.gain.setTargetAtTime(cBase,n+1.5,.6)}
function tone(f1,f2,dur,type,vol){if(!AC)return;const o=AC.createOscillator(),g=AC.createGain(),n=AC.currentTime;o.type=type||'sine';o.frequency.setValueAtTime(f1,n);o.frequency.exponentialRampToValueAtTime(f2,n+dur);g.gain.setValueAtTime(vol||.15,n);g.gain.exponentialRampToValueAtTime(.001,n+dur);o.connect(g);g.connect(master);o.start(n);o.stop(n+dur)}
const ding=()=>{tone(880,1320,.25);setTimeout(()=>tone(1320,1760,.35),120)},boom=()=>tone(160,40,.6,'triangle',.3),fail=()=>tone(300,90,.7,'sawtooth',.12);
function updAudio(){if(!AC)return;engG.gain.value=driving&&!live?.03+Math.min(.04,Math.abs(spd)/600):0;engO.frequency.value=45+Math.abs(spd)*5}

/* ---------- big text ---------- */
let bt;function big(a,b){const e=$('#big');e.innerHTML=`${esc(a)}<small>${esc(b||'')}</small>`;e.classList.add('on');clearTimeout(bt);bt=setTimeout(()=>e.classList.remove('on'),2600)}

/* ---------- night + fireworks ---------- */
{const c=document.createElement('canvas');c.width=2;c.height=512;const g=c.getContext('2d'),gr=g.createLinearGradient(0,0,0,512);gr.addColorStop(0,'#03051a');gr.addColorStop(.6,'#151a44');gr.addColorStop(1,'#3b2c5e');g.fillStyle=gr;g.fillRect(0,0,2,512);nightTex=new THREE.CanvasTexture(c)}
const spots=[[-40,30,-28],[40,30,-28],[-40,30,28],[40,30,28],[-40,30,-28],[40,30,-28],[-40,30,28],[40,30,28]].map(p=>{const s=new THREE.SpotLight(0xffffff,0,0,.9,.5);s.position.set(...p);scene.add(s);scene.add(s.target);return s});
tag('floodlights');
function setNight_old(on){scene.background=on?nightTex:dayTex;scene.fog.color.setHex(on?0x14163a:0xf2a07a);sun.intensity=on?.12:1.1;hemi.intensity=on?.45:.8;spots.forEach(s=>s.intensity=on?.45:0);ledM.emissiveIntensity=on?2:.9;WINM.forEach(m=>m.emissiveIntensity=on?1:.3)}
const FW=[];let celebrate=0;
function burst(x,y,z,col){const n=160,pos=new Float32Array(n*3),vel=new Float32Array(n*3);for(let i=0;i<n;i++){pos.set([x,y,z],i*3);const a=Math.random()*6.28,b=Math.acos(2*Math.random()-1),s=8+Math.random()*7;vel.set([Math.sin(b)*Math.cos(a)*s,Math.cos(b)*s,Math.sin(b)*Math.sin(a)*s],i*3)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));const p=new THREE.Points(g,new THREE.PointsMaterial({color:col,size:1.1,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));scene.add(p);FW.push({p,vel,life:2.4});boom()}
function updFW(dt){celebrate=Math.max(0,celebrate-dt);crowd.position.y=celebrate>0?Math.abs(Math.sin(clock.now()/80))*.45:0;
 for(let k=FW.length-1;k>=0;k--){const f=FW[k],a=f.p.geometry.attributes.position.array;f.life-=dt;for(let i=0;i<a.length;i+=3){f.vel[i+1]-=7*dt;a[i]+=f.vel[i]*dt;a[i+1]+=f.vel[i+1]*dt;a[i+2]+=f.vel[i+2]*dt;f.vel[i]*=.985;f.vel[i+2]*=.985}
  f.p.geometry.attributes.position.needsUpdate=true;f.p.material.opacity=Math.max(0,f.life/2.4);if(f.life<=0){scene.remove(f.p);f.p.geometry.dispose();FW.splice(k,1)}}}

/* ---------- live match ---------- */
// fix loop 2 (visual N4): physics/anchor point unchanged (y .38); the visible ball is a real-size (.15 u = 22 cm) 32x24
// sphere with a procedural panel texture, sitting on the grass and spinning about its own centre
const ball=new THREE.Group(),ballVis=(()=>{const c=document.createElement('canvas');c.width=512;c.height=256;const g=c.getContext('2d');g.fillStyle='#f4f4f0';g.fillRect(0,0,512,256);
 const b=document.createElement('canvas');b.width=512;b.height=256;const h=b.getContext('2d');h.fillStyle='#fff';h.fillRect(0,0,512,256);h.strokeStyle='#000';h.lineWidth=3;g.lineWidth=2;g.strokeStyle='rgba(90,96,104,.55)';
 for(let i=0;i<6;i++){const x0=i*512/6;for(const ctx2 of[g,h]){ctx2.beginPath();for(let y=0;y<=256;y+=4){const x=x0+Math.sin(y/256*Math.PI*2+i)*22;y?ctx2.lineTo(x,y):ctx2.moveTo(x,y)}ctx2.stroke()}}
 for(const y of[64,128,192])for(const ctx2 of[g,h]){ctx2.beginPath();for(let x=0;x<=512;x+=4){const yy=y+Math.sin(x/512*Math.PI*6+y)*14;x?ctx2.lineTo(x,yy):ctx2.moveTo(x,yy)}ctx2.stroke()}
 for(let i=0;i<3;i++){g.fillStyle=i==1?'#17c3b2':'#1b2540';g.beginPath();const cx=80+i*170,cy=128+(i-1)*40;g.ellipse(cx,cy,46,26,.5,0,6.283);g.fill();g.fillStyle='#ffc857';g.beginPath();g.ellipse(cx+30,cy+18,16,9,.5,0,6.283);g.fill()}
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;const bt=new THREE.CanvasTexture(b);
 const m=new THREE.Mesh(new THREE.SphereGeometry(.15,32,24),new THREE.MeshPhysicalMaterial({map:t,bumpMap:bt,bumpScale:-1.5,roughness:.42,clearcoat:.35,clearcoatRoughness:.35}));m.position.y=-.23;m.castShadow=true;m.receiveShadow=true;return m})();
ball.add(ballVis);ball.visible=false;scene.add(ball);
const FORM=[[-32,0],[-22,-14],[-22,-5],[-22,5],[-22,14],[-8,-16],[-8,-5],[-8,5],[-8,16],[6,-6],[6,6]];
const squads=[0,1].map(tm=>FORM.map(([x,z],i)=>{const p=person(i==0?0xffc857:tm?0xff5d5d:0x17c3b2,tm?0x1b2540:0xffffff,skins[i%5]);p.visible=false;p.userData.home=[tm?-x:x,z];return p}));
const allP=squads.flat();let live=null,lastResult=null,kickoffFrom=null;const bv=new THREE.Vector3();
tag('match');ball.name='ball';squads.forEach((sq,tm)=>sq.forEach((p,i)=>p.userData.role=i==0?(tm?'away-gk':'home-gk'):(tm?'away':'home')));
function startLive(gf,ga,opp,r){interiors.exitNow();const ev=[...Array(gf).fill(0),...Array(ga).fill(1)].map(tm=>({tm,m:3+Math.random()*84})).sort((a,b)=>a.m-b.m);
 live={t:0,dur:34,ev,sc:[0,0],opp,r,att:null,cd:0,end:0};closeAll();setNight(true);setCrowd(r.att/r.cap);player.visible=false;arrow.visible=beacon.visible=false;
 allP.forEach(p=>{p.visible=true;p.position.set(p.userData.home[0],0,p.userData.home[1])});ball.visible=true;ball.position.set(0,.38,0);bv.set(0,0,0);
 drawBoard({opp,gf:0,ga:0,att:r.att});$('#br').style.display='none';$('#skip').style.display='block';crowdTo(.12);big('KICK OFF',`${S.name} vs ${opp}`);bus.emit('kickoff',{opp,gf,ga,att:r.att,cap:r.cap,from:kickoffFrom});kickoffFrom=null}
function goal(tm){const L=live;L.sc[tm]++;bus.emit('goal',{tm,score:L.sc.slice(),min:Math.min(90,L.t/L.dur*90)});L.att=null;L.cd=1.8;drawBoard({opp:L.opp,gf:L.sc[0],ga:L.sc[1],att:L.r.att});
 if(tm==0){cheer();celebrate=3;[0x17c3b2,0xffc857,0xffffff,0xff5d5d].forEach((c,i)=>setTimeout(()=>burst((Math.random()-.5)*50,20+Math.random()*8,(Math.random()-.5)*30,c),i*260));big('GOAL!',S.name)}
 else{groan();big('GOAL',L.opp+' score')}}
function updLive(dt,t,rawDt){if(!live)return;const L=live,bp=ball.position;
 if(L.end){L.end-=dt;if(L.end<=0)endLive();return}
 L.t+=rawDt;const min=Math.min(90,L.t/L.dur*90);const m=$('#mtimer');m.style.display='block';m.innerHTML=`<b>${Math.floor(min)}'</b>${esc(S.name)} ${L.sc[0]} – ${L.sc[1]} ${esc(L.opp)}`;
 if(L.cd>0){L.cd-=dt;if(L.cd<=0){bp.set(0,.38,0);bv.set(0,0,0)}}
 else if(L.att===null&&L.ev.length&&L.ev[0].m<=min){const e=L.ev.shift();L.att=e.tm;bp.set(e.tm?10:-10,.38,(Math.random()-.5)*16);bv.set((e.tm?-36:36)-bp.x,0,(Math.random()-.5)*4-bp.z).normalize().multiplyScalar(18)}
 bp.addScaledVector(bv,dt);ballVis.rotation.x+=bv.length()*dt/.39;
 if(L.att===null){bv.multiplyScalar(Math.pow(.5,dt));if(Math.abs(bp.x)>33){bv.x*=-1;bp.x=Math.sign(bp.x)*33}if(Math.abs(bp.z)>22){bv.z*=-1;bp.z=Math.sign(bp.z)*22}}
 else if(Math.abs(bp.x)>35.4)goal(L.att);
 [0,1].forEach(tm=>{const sq=squads[tm],ds=sq.map(p=>p.position.distanceTo(bp)),ch=ds.map((d,i)=>[d,i]).filter(a=>a[1]>0).sort((a,b)=>a[0]-b[0]).slice(0,2).map(a=>a[1]),dir=tm?-1:1;
  sq.forEach((p,i)=>{const h=p.userData.home;let tx,tz;
   if(i==0){tx=h[0];tz=clamp(bp.z*.3,-4,4)}else if(ch.includes(i)){tx=bp.x;tz=bp.z}else{tx=h[0]+bp.x*.4+(L.att===tm?dir*7:0);tz=h[1]+(bp.z-h[1])*.25}
   const dx=tx-p.position.x,dz=tz-p.position.z,d=Math.hypot(dx,dz),v=Math.min(d*2,ch.includes(i)?8.5:6);
   if(d>.1){p.position.x+=dx/d*v*dt;p.position.z+=dz/d*v*dt;p.rotation.y=Math.atan2(-dx,-dz)}
   const s=d>.3?Math.sin(t*14+i)*.6:0;swing(p.userData,s);
   if(L.att===null&&L.cd<=0&&ds[i]<1){bv.set((tm?-36:36)-bp.x+(Math.random()-.5)*34,0,(Math.random()-.5)*30).normalize().multiplyScalar(8+Math.random()*7)}})});
 if(min>=90&&L.att===null&&!L.ev.length&&L.cd<=0){L.end=2.4;bus.emit('fulltime',{score:L.sc.slice()});big('FULL TIME',`${S.name} ${L.sc[0]} – ${L.sc[1]} ${L.opp}`);if(L.sc[0]>L.sc[1]){cheer();celebrate=2.4;burst(0,24,0,0xffc857)}}}
function skipLive(){const L=live;if(!L||L.end)return;while(L.ev.length){const e=L.ev.shift();L.sc[e.tm]++}if(L.att!==null)L.sc[L.att]++;L.att=null;L.t=L.dur;L.cd=0;L.end=.01;drawBoard({opp:L.opp,gf:L.sc[0],ga:L.sc[1],att:L.r.att})}
function endLive(){allP.forEach(p=>p.visible=false);ball.visible=false;live=null;setNight(false);player.visible=!driving;$('#mtimer').style.display='none';$('#br').style.display='';$('#skip').style.display='none';crowdTo(.015);refreshStadium();hud();$('#report').classList.add('on');bus.emit('matchEnd',lastResult)}

/* ---------- missions ---------- */
const JOBS=[
 {title:'Sponsor meeting',desc:'A CEO is waiting at the Sponsorship office. Get there before they walk.',steps:['spons'],time:40,reward:300e3,hype:1},
 {title:'Kit delivery',desc:'Grab the new shirts at the Team store and rush them to the Fan plaza stage.',steps:['store','plaza'],time:60,reward:250e3,hype:3},
 {title:'Food crisis',desc:'The kiosks ran out of buns. Pick up stock at Parking and race it to Concessions.',steps:['park','food'],time:60,reward:200e3,hype:2},
 {title:'Scout report',desc:'Collect the scout report at the Training center and take it to the Marketing tower.',steps:['train','mkt'],time:75,reward:220e3,hype:1},
 {title:'VIP escort',desc:'A celebrity lands at the VIP suites. Walk them to the Ticket office for photos.',steps:['vip','tickets'],time:60,reward:350e3,hype:4},
 {title:'Late for kickoff',desc:'Get from the Training center to the pitch before the gates open.',steps:['train','stadium'],time:45,reward:180e3,hype:1},
 {title:'TV interview',desc:'The TV crew is at the Fan plaza. Then head to the VIP suites for the live link.',steps:['plaza','vip'],time:70,reward:280e3,hype:3}];
const AR=id=>AREAS.find(a=>a.id===id);let mission=null,jobs=[];const newJobs=()=>{jobs=JOBS.slice().sort(()=>Math.random()-.5).slice(0,3)};newJobs();
const beacon=new THREE.Mesh(new THREE.CylinderGeometry(3,3,60,24,1,true),new THREE.MeshBasicMaterial({color:0xff5d5d,transparent:true,opacity:.35,depthWrite:false,side:THREE.DoubleSide}));beacon.visible=false;scene.add(beacon);
const arrow=new THREE.Mesh(new THREE.ConeGeometry(.55,1.6,4),new THREE.MeshBasicMaterial({color:0xff5d5d}));arrow.geometry.rotateX(Math.PI/2);arrow.visible=false;scene.add(arrow);tag('mission-markers');
function openPhone(){if(open()||live)return;renderPhone();$('#phone').classList.add('on')}
function renderPhone(){$('#plist').innerHTML=mission?`<div class="st"><small>Active job · ${Math.ceil(mission.left)}s left</small><b>${mission.title}</b><div>${mission.desc}</div></div><div class="acts"><button class="act" data-j="quit">Abandon job<small>No reward</small></button></div>`
 :`<div class="acts" style="grid-template-columns:minmax(0,1fr)">${jobs.map((j,i)=>`<button class="act" data-j="${i}">${j.title} · ${money(j.reward)}<small>${j.desc} ${j.time} seconds.</small></button>`).join('')}</div>`}
$('#plist').onclick=e=>{const b=e.target.closest('[data-j]');if(!b)return;if(b.dataset.j==='quit'){mission=null;$('#mtimer').style.display='none';closeAll();return}
 const j=jobs[+b.dataset.j];mission={...j,i:0,left:j.time};closeAll();big('NEW JOB',j.title);ding();bus.emit('missionStart',{title:j.title})};
// fix loop 1 (visual P1-2): gameplay beacons, rings and area labels never show in capture, photo mode or scripted shots
function cleanView(){const c=MODS.cameras;return clock.capture||document.body.classList.contains('capture')||!!(c&&(c.photo||c.shotActive))}
function updMission(dt,ob){if(live)return;if(!mission){arrow.visible=beacon.visible=false;return}
 const a=AR(mission.steps[mission.i]),m=$('#mtimer');if(!open())mission.left-=dt;
 beacon.visible=!cleanView();beacon.position.set(a.x,30,a.z);beacon.material.opacity=.25+.12*Math.sin(clock.now()/200);
 arrow.visible=beacon.visible;arrow.position.set(ob.position.x,driving?4.4:3.4,ob.position.z);arrow.lookAt(a.x,arrow.position.y,a.z);
 m.style.display='block';m.innerHTML=`<b>${Math.ceil(mission.left)}s</b>${mission.title} · get to ${a.name}`;
 if(Math.hypot(a.x-ob.position.x,a.z-ob.position.z)<5){mission.i++;ding();
  if(mission.i>=mission.steps.length){S.cash+=mission.reward;S.hype=clamp(S.hype+mission.hype,0,100);big('MISSION PASSED',`+${money(mission.reward)} · fans +${mission.hype}`);bus.emit('missionPassed',{title:mission.title});mission=null;newJobs();hud();save();m.style.display='none'}
  else toast('Got it. Next stop: '+AR(mission.steps[mission.i]).name)}
 else if(mission.left<=0){bus.emit('missionFailed',{title:mission.title});big('MISSION FAILED','Out of time');fail();mission=null;m.style.display='none'}}

/* ---------- graphics pass ---------- */
function noiseTex(base,amt,size,rep,extra){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');g.fillStyle=base;g.fillRect(0,0,size,size);
 const im=g.getImageData(0,0,size,size),d=im.data;for(let i=0;i<d.length;i+=4){const n=(Math.random()-.5)*amt;d[i]+=n;d[i+1]+=n;d[i+2]+=n}g.putImageData(im,0,0);if(extra)extra(g,size);
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rep[0],rep[1]);t.anisotropy=Math.min(8,R.capabilities.getMaxAnisotropy());return t}
const useMap=(m,t)=>{m.map=t;m.color.setHex(0xffffff);m.needsUpdate=true};
useMap(ground.material,noiseTex('#7d9858',30,256,[70,70],(g,s)=>{for(let i=0;i<500;i++){g.fillStyle=`rgba(${60+Math.random()*40|0},${100+Math.random()*50|0},40,.35)`;g.fillRect(Math.random()*s,Math.random()*s,2,5)}}));
useMap(plaza.material,noiseTex('#dcc9a8',16,256,[22,22],(g,s)=>{g.strokeStyle='rgba(110,90,70,.35)';g.lineWidth=2;for(let i=0;i<=s;i+=32){g.beginPath();g.moveTo(i,0);g.lineTo(i,s);g.stroke();g.beginPath();g.moveTo(0,i);g.lineTo(s,i);g.stroke()}}));
useMap(asphalt,noiseTex('#3c3f48',26,256,[10,10]));
{const d=[];for(let v=-125;v<=125;v+=9){d.push([v,.07,130,3.2,.05,.3],[v,.07,-130,3.2,.05,.3],[130,.07,v,.3,.05,3.2],[-130,.07,v,.3,.05,3.2])}inst(new THREE.MeshBasicMaterial({color:0xf2efe6}),d).castShadow=false}tag('lane-markings');
// stadium skin: vertical steel ribbons with LED points
{const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');g.fillStyle='#c6cdd6';g.fillRect(0,0,256,256);
 for(let x=0;x<256;x+=16){const gr=g.createLinearGradient(x,0,x+16,0);gr.addColorStop(0,'#e9eef4');gr.addColorStop(.5,'#b4bcc7');gr.addColorStop(1,'#8f98a5');g.fillStyle=gr;g.fillRect(x+1,0,14,256)}
 g.fillStyle='rgba(40,50,64,.55)';for(let y=0;y<256;y+=64)g.fillRect(0,y,256,3);
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(1,3);useMap(steel,t);steel.metalness=.7;steel.roughness=.3}
// LED ad boards around the pitch
const adC=document.createElement('canvas');adC.width=1024;adC.height=64;const adT=new THREE.CanvasTexture(adC);adT.wrapS=THREE.RepeatWrapping;adT.repeat.set(3,1);
function drawAds(){const g=adC.getContext('2d'),items=[[S?S.name.toUpperCase():'CAPITAL CITY CF','#17c3b2','#03261f'],['PLAZA BREWING CO.','#ffc857','#2a1a00'],['VOLT MOTORS','#ffffff','#0d1b2a'],['SEASON TICKETS ON SALE','#ff5d5d','#ffffff']];
 items.forEach((it,i)=>{g.fillStyle=it[2];g.fillRect(i*256,0,256,64);g.fillStyle=it[1];g.font='700 26px Barlow, sans-serif';g.textAlign='center';g.fillText(it[0].slice(0,20),i*256+128,42)});adT.needsUpdate=true}
{const am=new THREE.MeshBasicMaterial({map:adT,toneMapped:false});[[0,-25.5,70,0],[0,25.5,70,Math.PI],[-38,0,46,Math.PI/2],[38,0,46,-Math.PI/2]].forEach(([x,z,w,r])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,1.1,.25),am);m.position.set(x,.65,z);m.rotation.y=r;scene.add(m)})}tag('ad-boards');
// flags on the corner towers
const flags=[];[Math.PI/4,3*Math.PI/4,5*Math.PI/4,7*Math.PI/4].forEach((t,i)=>{const[x,z]=sp(t,1.32);const pole=new THREE.Mesh(new THREE.CylinderGeometry(.12,.12,8,6),M(0xdddddd));pole.position.set(x,32,z);scene.add(pole);
 const f=new THREE.Mesh(new THREE.PlaneGeometry(4.5,2.6,8,1),M(i%2?0x17c3b2:0xffffff,{side:THREE.DoubleSide}));f.geometry.translate(2.25,0,0);f.position.set(x,34.6,z);scene.add(f);flags.push(f)});tag('flags');
// street lamps around the plaza
const lampM=M(0xfff1c8,{emissive:0xffd27a,emissiveIntensity:.15});
{const poles=[],heads=[];for(let a=0;a<360;a+=20){const r=a*Math.PI/180,x=Math.cos(r)*100,z=Math.sin(r)*90;if(blocked(x,z,2)||AREAS.some(q=>Math.hypot(q.x-x,q.z-z)<8))continue;poles.push([x,3.5,z,.25,7,.25]);heads.push([x,7.2,z,1.1,.35,1.1]);colliders.push({x,z,hw:.3,hd:.3})}
 inst(M(0x2c313b,{metalness:.6,roughness:.4}),poles);inst(lampM,heads).castShadow=false}tag('street-lamps');
// ENGINE: sky, HDRI reflections, tone mapping (AgX), exposure and fog are owned by render.js per time of day.
// three r152+ colour management converts hex colours to linear automatically, so the old manual sRGB->linear pass is gone;
// canvas textures used as colour maps are tagged sRGB here instead.
{const done=new Set();scene.traverse(o=>{const ms=o.material?(Array.isArray(o.material)?o.material:[o.material]):[];
 ms.forEach(m=>{if(done.has(m)||m.isShaderMaterial)return;done.add(m);['map','emissiveMap'].forEach(k=>{if(m[k])m[k].colorSpace=THREE.SRGBColorSpace});m.needsUpdate=true})})}
[dayTex,nightTex].forEach(t=>t.colorSpace=THREE.SRGBColorSpace);
// floodlights: physical units (candela) now that lights are physically based
spots.forEach(s=>{s.decay=2;s.angle=.75;s.penumbra=.6;s.target.position.set(0,0,0)});
const FLOOD=1400,ROAM_TOD=(()=>{const q=new URLSearchParams(location.search).get('tod');return q&&engine.TOD[q]?q:'nosun'})(); // user request 2026-12-18: no sunlight by default (?tod=golden brings the sunset back)
engine.attach({scene,camera:cam,hemi});
// fix loop 1: the 8 floods only exist in the light list while lit (8 idle spot lights cost ~30 fps in window rooms).
// Programs for the new light set compile in the background first; the switch lands when they are ready (instant in capture).
let spotsOn=false,spotsTok=0;
function setSpotsOn(on){if(on===spotsOn)return;spotsOn=on;const tok=++spotsTok,apply=()=>{if(tok===spotsTok){spots.forEach(s=>s.visible=on);engine.floodShadow=on&&spots[0].castShadow;engine.syncSunShadow()}};
 if(clock.capture||!R.compileAsync){apply();return}
 const fs0=engine.floodShadow;spots.forEach(s=>s.visible=on);engine.floodShadow=on&&spots[0].castShadow;engine.syncSunShadow();let p=null;try{p=R.compileAsync(scene,cam)}catch(e){}spots.forEach(s=>s.visible=!on);engine.floodShadow=fs0;engine.syncSunShadow();
 Promise.race([p||Promise.resolve(),new Promise(r=>setTimeout(r,4000))]).then(apply,apply)}
spots.forEach(s=>s.visible=false);
// fix loop 2 (visual N3): 2 diagonal floods (masts +x+z and -x-z) cast soft shadows on High/Cinematic, so every player
// gets 2 shadow fans; Low/Medium use the blob decals from characters.js
function floodShadows(tier){const on=tier==='high'||tier==='cinematic';
 // the 2 shadowed floods carry 2x the light (the other 6 carry .67x, same total) so their shadows read at ~25 % density
 spots.forEach((s,i)=>{s.userData.fk=on?(i===0||i===2?2:2/3):1;if(s.intensity>0)s.intensity=FLOOD*s.userData.fk});[spots[0],spots[2]].forEach(s=>{if(s.castShadow!==on){s.castShadow=on;if(s.shadow.map){s.shadow.map.dispose();s.shadow.map=null}}
 s.shadow.mapSize.set(tier==='cinematic'?2048:1024,tier==='cinematic'?2048:1024);s.shadow.bias=-.0005;s.shadow.normalBias=.02;s.shadow.radius=tier==='cinematic'?4:3;s.shadow.camera.near=8;s.shadow.camera.far=90})}
floodShadows(engine.tier);engine.onQuality(floodShadows);
// fix loop 2 (perf P1-2): compile the night light set (8 floods, 2 shadowed) once at boot behind the start screen and load
// the night HDRI, so kickoff/full time only swap cached programs (the switch used to hitch 200-480 ms)
async function prewarmNight(){if(clock.capture||!R.compileAsync)return;const tn=engine.TOD.night,el=tn.el*Math.PI/180,az=tn.az*Math.PI/180;
 try{await withTimeout(engine._loadHdri(tn.hdri,new THREE.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),-Math.cos(az)*Math.cos(el))),6000)}catch(e){}
 const sc0=engine.sun.castShadow;engine.sun.castShadow=!spots[0].castShadow;spots.forEach(s=>s.visible=true);let p=null;try{p=R.compileAsync(scene,cam)}catch(e){}spots.forEach(s=>s.visible=spotsOn);engine.sun.castShadow=sc0;try{await withTimeout(p||Promise.resolve(),8000)}catch(e){}}
function setNight(on){engine.setTimeOfDay(on?'night':ROAM_TOD);setSpotsOn(on);spots.forEach(s=>s.intensity=on?FLOOD*(s.userData.fk||1):0);ledM.emissiveIntensity=on?1.6:.9;lampM.emissiveIntensity=on?3:.15;WINM.forEach(m=>m.emissiveIntensity=on?1.2:.3);bus.emit('night',{on})}
function updGfx(dt,t){adT.offset.x=(adT.offset.x+dt*.04)%1;flags.forEach((f,i)=>{f.rotation.y=Math.sin(t*2.2+i)*.35})}

/* ---------- loop ---------- */
function resize(){engine.resize();const d=Math.min(devicePixelRatio,2);mc.width=mc.clientWidth*d;mc.height=mc.clientHeight*d}
addEventListener('resize',resize);
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let last=clock.now();const camLook=new THREE.Vector3(0,4,0);engine.focusTarget=camLook; // ENGINE: default DOF focus = what the game camera looks at
// ENGINE: rAF only drives tick() when the capture clock is not in control (src/capture.js)
function frame(now){if(!clock.capture)tick(clock.now());requestAnimationFrame(frame)}
function tick(now,opt){const dt=Math.min(.05,(now-last)/1000),t=now/1000;const raw=Math.min(.5,(now-last)/1000);last=now;if(cine>0){cine-=raw;if(cine<=0){document.body.classList.remove('cine');if(drone)toggleCam();toast('Press P for jobs on your phone. V for the drone view.')}}
let busy=!!open()||!!live||cine>0||interiors.busy(),f=busy?0:((keys.KeyW||keys.ArrowUp)?1:0)-((keys.KeyS||keys.ArrowDown)?1:0),tr=busy?0:((keys.KeyA||keys.ArrowLeft)?1:0)-((keys.KeyD||keys.ArrowRight)?1:0),sx=-tr;
 if(!mdrag&&camYawVel){camYaw+=camYawVel*dt;camYawVel*=Math.exp(-dt/.16);if(Math.abs(camYawVel)<.02)camYawVel=0}   // MOVIE PASS: fling coast
 const rc=ss01((t-lastDragT-.8)/.7);   // MOVIE PASS: no auto-recenter for 0.8 s after a drag, then eases back in over 0.7 s
 if(SIT.on){if(SIT.state==='seated'&&(f||tr))standUp();f=tr=sx=0;spd=0;updSit(dt)}
 if(driving){spd+=f*veh.userData.max*.8*dt;spd*=Math.pow(.55,dt);spd=clamp(spd,-10,veh.userData.max);yaw+=tr*dt*1.9*clamp(spd/8,-1,1);mvYaw=yaw;if(!mdrag){let e=yaw-camYaw;e=Math.atan2(Math.sin(e),Math.cos(e));camYaw+=e*(1-Math.exp(-dt*(Math.abs(spd)>1?2.2:.4)*rc));camPitch-=camPitch*(1-Math.exp(-dt*(Math.abs(spd)>1?1.5:.3)*rc))}}else{ // CONTROLS: mouse-drag look while driving, eases back behind the vehicle
   // CONTROLS: camera-relative movement, owner turns to face where they run
  if(f||sx){const c=camYaw,dx=-Math.sin(c)*f+Math.cos(c)*sx,dz=-Math.cos(c)*f-Math.sin(c)*sx;mvYaw=Math.atan2(-dx,-dz);let d=mvYaw-yaw;d=Math.atan2(Math.sin(d),Math.cos(d));yaw+=d*Math.min(1,dt*14);
   if(!mdrag&&f>=0){let e=yaw-camYaw;e=Math.atan2(Math.sin(e),Math.cos(e));camYaw+=e*(1-Math.exp(-dt*(f>0?1.6:.5)*rc))}}
  { const tgt=(f||sx)&&!SIT.on?((keys.ShiftLeft||keys.ShiftRight)?14:7.5):0;if(busy)spd=0;else spd+=(tgt-spd)*(1-Math.exp(-dt/.12));if(Math.abs(spd)<.05)spd=0 }   // MOVIE PASS: start/stop ramp (tau .12 s), top speeds unchanged
  if(interiors.busy()){air=false;vy=0}else if(air&&interiors.active){vy-=20*dt;player.position.y+=vy*dt;if(player.position.y<=gy){player.position.y=gy;air=false;vy=0;bus.emit('playerLand',{})}}}
 const ob=driving?veh:player,rad=driving?1.8:.6,mx=ob.position.x-Math.sin(mvYaw)*spd*dt,mz=ob.position.z-Math.cos(mvYaw)*spd*dt;
 const foot=!driving&&!interiors.active; // WALK-IN STADIUM: on foot in the district/bowl -> 3D walkable model
 if(foot&&!interiors.busy()&&!SIT.on){const p=player.position,tol=air?.04:SL.STEP;
  if(spd){const ox=p.x,oz=p.z,ledge=(x,z)=>{if(air)return false;const f=SL.floorAt(x,z,p.y+SL.STEP);return f!==null&&f<p.y-1.0}; // handrails: no walking off a drop > 1 m (jump to drop)
   if(footFree(p,mx,p.z,tol)&&!ledge(mx,p.z))p.x=mx;if(footFree(p,p.x,mz,tol)&&!ledge(p.x,mz))p.z=mz;
   if(Math.hypot(p.x-ox,p.z-oz)<spd*dt*.3){const st=spd*dt; // wall/rail slide: try turning the step up to 80 deg either way
    for(const k of [.35,-.35,.7,-.7,1.05,-1.05,1.4,-1.4]){const a=mvYaw+k,x=ox-Math.sin(a)*st*Math.cos(k),z=oz-Math.cos(a)*st*Math.cos(k);if(footFree(p,x,z,tol)&&!ledge(x,z)){p.x=x;p.z=z;break}}}
   // UNSTUCK: input held but not moving for .6 s -> hop to the nearest free floor spot, preferring the way you are pushing
   if(!air&&(f||sx)&&Math.hypot(p.x-ox,p.z-oz)<spd*dt*.15){STUCK+=dt;if(STUCK>.6){STUCK=0;let best=null,bs=1e9;
    for(const r of [.5,.9,1.4,2])for(let i=0;i<16;i++){const a=i/16*Math.PI*2,x=p.x-Math.sin(a)*r,z=p.z-Math.cos(a)*r,fl=SL.floorAt(x,z,p.y+SL.STEP);
     if(fl===null||fl>p.y+SL.STEP||fl<p.y-SL.STEP||blockedFoot(x,z,fl,SL.STEP))continue;let da=Math.abs(Math.atan2(Math.sin(a-mvYaw),Math.cos(a-mvYaw)));const sc=da*2+r-(fl-p.y);if(sc<bs){bs=sc;best=[x,fl,z]}}
    if(best)p.set(best[0],best[1],best[2])}}else STUCK=0}else STUCK=0;
  { const c=!air&&SL.escalatorAt(p.x,p.z,p.y); if(c){const nx=p.x+c[0]*dt,nz=p.z+c[1]*dt;if(!blockedFoot(nx,nz,p.y,SL.STEP)){p.x=nx;p.z=nz}} }   // escalator carry
  footVertical(dt)}
 else{const blk=interiors.active?interiors.blocked:blocked; // ENGINE: interior rooms use their own walkable bounds
 if(!blk(mx,ob.position.z,rad))ob.position.x=mx;else if(driving)spd*=-.3;
 if(!blk(ob.position.x,mz,rad))ob.position.z=mz;else if(driving)spd*=-.3}
 ob.rotation.y=yaw;const sw=!driving&&Math.abs(spd)>.1?Math.sin(t*(Math.abs(spd)>8?16:10))*.6:0;swing(player.userData,sw);
 const dist=driving?16:12,h=driving?8:6.5;let want,look;
 if(live){want=new THREE.Vector3(ball.position.x*.6,23,29);look=ball.position.clone()}else if(drone){fly+=dt*(reduce?0:.06);want=new THREE.Vector3(Math.sin(fly)*125,78,Math.cos(fly)*125+10);look=new THREE.Vector3(0,4,0)}
 else{want=new THREE.Vector3(ob.position.x+Math.sin(camYaw)*dist,h,ob.position.z+Math.cos(camYaw)*dist);look=new THREE.Vector3(ob.position.x,3,ob.position.z)}
 // ENGINE: camera chain = interior rig (if inside) -> default rig -> cameras.js override -> capture override
 const icam=!live&&interiors.active?interiors.camera(ob,camYaw,dt):null;
 if(icam){cam.position.lerp(icam.want,1-Math.pow(.002,dt));camLook.lerp(icam.look,1-Math.pow(.0005,dt));cam.lookAt(camLook)}
 else{cam.position.lerp(want,1-Math.pow(drone||live?.2:.002,dt));camLook.lerp(look,1-Math.pow(drone||live?.05:.0005,dt));cam.lookAt(camLook)}
 mods.camera({mode:live?'live':interiors.active?'interior':drone?'drone':cine>0?'intro':'follow',cam,camLook,dt,t,ob,yaw:camYaw,pitch:camPitch,ball,live,drone,driving,spd,interior:interiors.active&&interiors.active.id});
 near=null;let bd=7;if(!interiors.active)AREAS.forEach(a=>{const dd=Math.hypot(a.x-ob.position.x,a.z-ob.position.z);if(dd<bd){bd=dd;near=a}});
 DLG.tick(interiors.active||!live?player.position:{x:1e9,z:1e9});
 const pr=$('#prompt');let msg='',sim='';if(!busy){const dm=driving||SIT.on?'':interiors.prompt(ob);if(SIT.on)msg=SIT.state==='seated'?'<kbd>E</kbd>Stand up':'';else if(near)msg=`<kbd>E</kbd>Manage ${near.name}`;else if(!driving&&!interiors.active&&MODS['stadium-interior']&&(sim=MODS['stadium-interior'].prompt(ob.position)))msg=sim;else if(dm)msg=dm;else if(!driving&&nearSeat())msg='<kbd>E</kbd>Sit down';else if(talkFan())msg='<kbd>E</kbd>Talk to the fan';else if(interiors.active){}else if(driving)msg='<kbd>F</kbd>Get out of the cart';else{const v=nearVeh();if(v)msg=v===cart?'<kbd>F</kbd>Drive the golf cart':v.userData.stolen?'<kbd>F</kbd>Get in the car':'<kbd>F</kbd>Take this car'}}
 pr.style.display=msg?'block':'none';if(msg&&pr.innerHTML!==msg)pr.innerHTML=msg;
 const cv=cleanView();markers.forEach((m,i)=>{m.visible=m.userData.ring.visible=!live&&!interiors.active&&!cv;m.material.opacity=reduce?.22:.16+.1*Math.sin(t*2+i)});
 AREAS.forEach(a=>{if(a.label){const d=Math.hypot(a.x-cam.position.x,a.z-cam.position.z);a.label.visible=!live&&!interiors.active&&!cv&&d>22&&d<150}});
 traffic.forEach(g=>{if(g.userData.stolen)return;g.userData.s+=g.userData.v*dt;const[x,z,side]=loopPos(g.userData.s);g.position.set(x,0,z);g.rotation.y=[-Math.PI/2,Math.PI,Math.PI/2,0][side]});
 roofPanels.forEach((p,i)=>{p.visible=true;const target=S.roof?p.userData.x:p.userData.x+(i<3?-1:1)*(28+i%3*-6);p.position.x+=(target-p.position.x)*Math.min(1,dt*2);p.visible=Math.abs(p.position.x)<62});
 updLive(dt,t,raw);updGfx(dt,t);updMission(dt,ob);updNPC(dt,t);updFW(dt);updAudio();
 mods.update(dt,t);interiors.update(dt,t);
 if(!opt||opt.render!==false)engine.render(raw>0?Math.min(raw,.25):dt);drawMini()}

/* ---------- ENGINE: builder modules, interiors, capture, quality ---------- */
const reducedMotion=reduce;
// read-only handles for builders (see design/engine-notes.md). Do not change colliders, AREAS or S from a module.
const refs={THREE,scene,camera:cam,renderer:R,sun,hemi,ground,plaza,asphalt,lot,crowd,crowdAll,roof,roofPanels,upper,sb,player,cart,traffic,fans,squads,allP,ball,spots,ledM,lampM,WINM,steel,white,seatT,seatL,markers,flags,beacon,arrow,PEOPLE,
 colliders:Object.freeze(colliders.slice()),areas:Object.freeze(AREAS.map(a=>({id:a.id,name:a.name,cat:a.cat,x:a.x,z:a.z}))),
 parts:name=>{const o=[];scene.traverse(x=>{if(x.userData.part===name)o.push(x)});return o},
 stadium:{RX0,RZ0,NP,superellipse:sp,inGap,layout:SL,get mod(){return MODS['stadium-interior']}},worldSeatsFn:()=>worldSeats(),audioCtx:()=>AC,audioMaster:()=>master,
 audioLegacy:{get crowdG(){return crowdG},get engG(){return engG}}}; // INTEGRATE: audio.js replaces the legacy crowd/engine noise layers (design/audio-notes.md hook 1)
const freezeDeep=o=>{if(o&&typeof o==='object'){Object.freeze(o);Object.values(o).forEach(freezeDeep)}return o};
const state=()=>S?freezeDeep(structuredClone(S)):null;
const MODS={};
const PANELS={finance:'report',season:'stadium',suites:'vip',tickets:'tickets',concessions:'food',store:'store',marketing:'mkt',sponsorship:'spons',parking:'park',training:'train',plaza:'plaza'};
function openPanel(name){if(live)return false;closeAll();const id=PANELS[name]||name;
 if(id==='phone'){openPhone();return true}if(id==='map'){openMap();return true}
 if(id==='report'){if(S&&S.last&&$('#rbody').innerHTML.trim()){$('#report').classList.add('on');bus.emit('panel',{id:'report'});return true}return openPanel('stadium')}
 const a=AR(id);if(!a)return false;openArea(a);return true}
const ctx={THREE,engine,assets,bus,events:bus,refs,scene,camera:cam,renderer:R,layers:LAYERS,state,lastMatch:()=>lastResult?freezeDeep(structuredClone(lastResult)):null,
 quality:()=>engine.tier,reducedMotion,openPanel,playMatch:(o={})=>{kickoffFrom=o.from||null;const go=()=>{if(!open())playMatch()};interiors.active?interiors.exit().then(go):go()},
 get characters(){return MODS.characters||null},get cameras(){return MODS.cameras||null},get audio(){return MODS.audio||null},get world(){return MODS.world||null},get interiors(){return interiors}};
const mods={update(dt,t){for(const k in MODS){const m=MODS[k];if(m.update)try{m.update(dt,t,ctx)}catch(e){console.warn('['+k+'] update',e);m.update=null}}},
 camera(c){for(const k of['cameras']){const m=MODS[k];if(m&&m.override)try{if(m.override(c,ctx))return true}catch(e){console.warn('[cameras] override',e);m.override=null}}return false}};
bus.on('fulltime',()=>{try{engine.resetAdaptive&&engine.resetAdaptive()}catch(e){}}); // fix loop 1 (perf P2-7)
bus.on('*',(d,type)=>{for(const k in MODS){const m=MODS[k];if(m.onEvent)try{m.onEvent(type,d,ctx)}catch(e){console.warn('['+k+'] onEvent',e)}}});
engine.onTimeOfDay(tod=>{for(const k in MODS){const m=MODS[k];if(m.setTimeOfDay)try{m.setTimeOfDay(tod,ctx)}catch(e){console.warn('['+k+'] tod',e)}}});
engine.onQuality(q=>{for(const k in MODS){const m=MODS[k];if(m.setQuality)try{m.setQuality(q,ctx)}catch(e){console.warn('['+k+'] quality',e)}}});
const interiors=createInteriorManager({THREE,engine,assets,scene,cam,bus,player,ctx,closeAll,toast,isOpen:()=>!!open(),isLive:()=>!!live,
 setYaw:v=>{yaw=mvYaw=camYaw=v},getYaw:()=>yaw,stopPlayer:()=>{spd=0;for(const k in keys)keys[k]=false}});
async function loadModules(){const names=['world','characters','cameras','audio','stadium-interior'];
 const res=await Promise.allSettled(names.map(n=>import(`./${n}.js`)));
 await Promise.allSettled(res.map(async(r,i)=>{if(r.status!=='fulfilled'){console.warn('['+names[i]+'] failed to load',r.reason);return}
  const m=r.value.default||r.value;MODS[names[i]]=m;if(m.init)await m.init(ctx)}));
 for(const k in MODS){const m=MODS[k];try{m.setQuality&&m.setQuality(engine.tier,ctx);m.setTimeOfDay&&m.setTimeOfDay(engine.tod,ctx)}catch(e){console.warn(e)}}}
const withTimeout=(p,ms)=>Promise.race([p,new Promise(r=>setTimeout(r,ms))]);
const TIERS=['low','medium','high','cinematic'],TIER_NAME={low:'Low',medium:'Medium',high:'High',cinematic:'Cinematic'};
function gfxLabel(){const b=$('#bGfx');if(b)b.firstChild.textContent='Graphics: '+TIER_NAME[engine.tier]}
function setQuality(v){if(!TIERS.includes(v))return;engine.setQuality(v);gfxLabel();bus.emit('quality',{tier:v})}
Object.defineProperty(window,'QUALITY',{get:()=>engine.tier,set:setQuality,configurable:true});
if($('#bGfx'))$('#bGfx').onclick=()=>setQuality(TIERS[(TIERS.indexOf(engine.tier)+1)%TIERS.length]);gfxLabel();
function start(s){S=s;bus.emit('start',{name:s.name});closeAll();$('#intro').classList.remove('on');refreshStadium();hud();save();resize();crowdTo(.015);cine=4.5;document.body.classList.add('cine');big('OWNER MODE',S.name+' · Stadium district')}
if(S){$('#bCont').style.display='';$('#contNote').textContent=`${S.name} · season ${S.season}, match ${S.match+1}`}
$('#bStart').onclick=()=>{try{start(fresh(($('#nm').value||'').trim().slice(0,28)||'Capital City CF'))}catch(e){toast('Start failed: '+e.message);console.error(e)}};const _old=()=>start(fresh(($('#nm').value||'').trim().slice(0,28)||'Capital City CF'));
$('#bCont').onclick=()=>start(S);
// ENGINE: lighting/HDRI and builder modules load before the start button unlocks (capped so a slow asset never blocks play)
if(!S)S=fresh(); // ENGINE: moved ahead of the async waits below (font-ready callback reads S); same value as before
await withTimeout(engine.setTimeOfDay(ROAM_TOD),15000);
await withTimeout(loadModules(),25000);
installCapture({engine,bus,cam,camLook,scene,player,tick,resetClock:n=>{last=n},roomBusy:()=>interiors.busy(),
 actions:{playMatch:()=>playMatch(),skipLive,setNight,tod:n=>engine.setTimeOfDay(n),startGame:()=>start(S||fresh()),closeAll,
  enterInterior:id=>{if(interiors.active&&interiors.active.id===id)return;interiors.exitNow();return interiors.enter(id)},exitInterior:()=>interiors.exitNow(),teleport:(x,z,ry)=>{interiors.exitNow();if(driving)toggleCart();player.position.set(x,0,z);if(ry!==undefined)yaw=mvYaw=camYaw=ry},
  drone:on=>{if(!!on!==drone)toggleCam()},skipIntro:()=>{if(cine>0)cine=1e-4}},getState:()=>({live:!!live,drone,driving,interior:interiors.active&&interiors.active.id,S:state()}),modules:MODS});
window.__game={stadium:{layout:SL,tiers(n){S.seatLvl=n;refreshStadium()},place(x,y,z,yw,pt){interiors.exitNow();if(driving)toggleCart();player.position.set(x,y,z);air=false;vy=0;if(yw!==undefined)yaw=mvYaw=camYaw=yw;if(pt!==undefined)camPitch=pt},get air(){return air},get yaw(){return camYaw},set yaw(v){yaw=mvYaw=camYaw=v},set pitch(v){camPitch=v},get mod(){return MODS['stadium-interior']}},sit:{get active(){return SIT.on},get state(){return SIT.state},get seat(){return SIT.seat},worldSeats,seats:seatsHere},engine,R,scene,cam,bus,refs,assets,interiors,THREE,get S(){return S},get live(){return live},playMatch,skipLive,setNight,openPanel,get modules(){return MODS}};
if(!S)S=fresh();$('#bCam').textContent='Back to player (V)';refreshStadium();hud();resize();requestAnimationFrame(frame);
await prewarmNight();
{const b=$('#bStart');b.disabled=false;delete b.dataset.err;b.innerHTML='Enter the district<small>New club, $12M in the bank</small>';window.__ready=true}
