import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const fade=m=>Math.max(0,1-m/18);
// What should "me" hear from "s"? returns {vol, echo}
function voiceMix(me,s,players){
 const off={vol:0,echo:false};
 if(!s.alive){
  if(!me.alive)return off;
  if(s.spectating===me.id)return{vol:1,echo:false};
  const host=players.get(s.spectating);
  return host&&d(me,host)<=5?{vol:0.7,echo:true}:off;
 }
 const ear=me.alive?me:players.get(me.spectating);
 return ear?{vol:ear.id===s.id?1:fade(d(ear,s)),echo:false}:off;
}
class GhostVoice{
 constructor(send){this.send=send;this.peers=new Map();this.level=0;this.ice=[];}
 async init(){
  this.ctx=new (window.AudioContext||window.webkitAudioContext)();this.ctx.resume();
  try{this.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}});}catch{return false;}
  this.an=this.ctx.createAnalyser();this.an.fftSize=256;this.ctx.createMediaStreamSource(this.stream).connect(this.an);
  const buf=new Uint8Array(256);
  setInterval(()=>{this.an.getByteTimeDomainData(buf);this.level=Math.sqrt(buf.reduce((s,v)=>s+((v-128)/128)**2,0)/256);},100);
  return true;
 }
 peer(id){
  if(this.peers.has(id))return this.peers.get(id);
  const pc=new RTCPeerConnection({iceServers:this.ice});
  const P={pc,q:Promise.resolve()};this.peers.set(id,P);
  if(this.stream)this.stream.getTracks().forEach(t=>pc.addTrack(t,this.stream));
  else pc.addTransceiver('audio',{direction:'recvonly'});
  pc.onicecandidate=e=>e.candidate&&this.send({type:'rtc',to:id,data:{ice:e.candidate}});
  pc.ontrack=e=>{
   const c=this.ctx,stream=new MediaStream([e.track]),a=new Audio();a.srcObject=stream;a.muted=true;a.playsInline=true;a.play();
   const src=c.createMediaStreamSource(stream),dry=c.createGain(),wet=c.createGain(),delay=c.createDelay(),fb=c.createGain();
   delay.delayTime.value=0.22;fb.gain.value=0.45;dry.gain.value=wet.gain.value=0;
   const pan=c.createStereoPanner?c.createStereoPanner():c.createGain();pan.connect(c.destination);src.connect(dry).connect(pan);src.connect(wet);wet.connect(delay);delay.connect(fb).connect(delay);delay.connect(c.destination);
   Object.assign(P,{dry,wet,pan});
  };
  return P;
 }
 async call(id){const P=this.peer(id);await P.pc.setLocalDescription();this.send({type:'rtc',to:id,data:{sdp:P.pc.localDescription}});}
 signal(from,data){
  const P=this.peer(from);
  P.q=P.q.then(async()=>{
   if(data.ice)return P.pc.addIceCandidate(data.ice);
   await P.pc.setRemoteDescription(data.sdp);
   if(data.sdp.type==='offer'){await P.pc.setLocalDescription();this.send({type:'rtc',to:from,data:{sdp:P.pc.localDescription}});}
  }).catch(console.warn);
 }
 update(me,players){
  for(const [id,P] of this.peers){
   const s=players.get(id);if(!P.dry||!s)continue;
   const m=voiceMix(me,s,players);
   P.dry.gain.value=m.vol;P.wet.gain.value=m.echo?m.vol:0;
   const ear=me.alive?me:players.get(me.spectating);
   if(P.pan.pan)P.pan.pan.value=ear&&s.alive&&ear.id!==s.id?Math.sin(ear.yaw-Math.atan2(ear.x-s.x,ear.z-s.z))*0.8:0;
  }
 }
 drop(id){this.peers.get(id)?.pc.close();this.peers.delete(id);}
}
const $=id=>document.getElementById(id);
const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,0.1,100);
const ren=new THREE.WebGLRenderer();ren.setPixelRatio(Math.min(devicePixelRatio,1.5));
ren.shadowMap.enabled=true;ren.shadowMap.type=THREE.PCFSoftShadowMap;ren.toneMapping=THREE.ACESFilmicToneMapping;ren.toneMappingExposure=1.25;ren.setSize(innerWidth,innerHeight);document.body.prepend(ren.domElement);
onresize=()=>{cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();ren.setSize(innerWidth,innerHeight);};
const amb=new THREE.AmbientLight(0x8899cc,0.25),torch=new THREE.SpotLight(0xfff0cc,60,22,0.5,0.5,1.2);
torch.position.set(0,0,0);torch.target.position.set(0,0,-1);cam.add(torch,torch.target);scene.add(cam,amb,new THREE.HemisphereLight(0x6f86b8,0x2a1c14,0.35));
torch.castShadow=true;torch.shadow.mapSize.set(512,512);torch.shadow.bias=-0.002;
// textures are painted in code, so there are no image files to upload
function tex(brick,repeat=1){
 const k=document.createElement('canvas');k.width=k.height=256;const x=k.getContext('2d');
 x.fillStyle='#777';x.fillRect(0,0,256,256);
 const h=brick?32:64,w=64;
 for(let j=0;j<256/h;j++)for(let i=-1;i<5;i++){const s=170+Math.random()*70|0;x.fillStyle=`rgb(${s},${s},${s})`;x.fillRect(i*w+(brick&&j%2?32:0)+2,j*h+2,w-4,h-4);}
 for(let i=0;i<2500;i++){x.fillStyle=`rgba(0,0,0,${Math.random()*0.35})`;x.fillRect(Math.random()*256,Math.random()*256,3,3);}
 const t=new THREE.CanvasTexture(k);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat,repeat);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const brickTex=tex(true),tileTex=tex(false);
function part(g,geo,color,x,y,z,parent=g,extra={}){const m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color,roughness:0.75,...extra}));m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;}
function human(shirt,skin=0xc99270,eye=0x111111){
 const g=new THREE.Group(),cap=(r,l)=>new THREE.CapsuleGeometry(r,l,4,10),ball=r=>new THREE.SphereGeometry(r,14,12);
 part(g,cap(0.27,0.45),shirt,0,1.12,0);part(g,ball(0.22),skin,0,1.72,0);
 part(g,new THREE.SphereGeometry(0.235,14,8,0,7,0,1.4),0x2b1d14,0,1.74,0);
 part(g,new THREE.BoxGeometry(0.36,0.45,0.2),0x3d4a32,0,1.15,0.32);
 for(const s of [-1,1])part(g,ball(0.035),eye,s*0.08,1.75,-0.205,g,{emissive:eye});
 g.limbs=[[-0.37,1.42,1,shirt],[0.37,1.42,-1,shirt],[-0.14,0.75,-1,0x2f3440],[0.14,0.75,1,0x2f3440]].map(([x,y,dir,col])=>{
  const p=new THREE.Group();p.position.set(x,y,0);g.add(p);part(g,cap(col===shirt?0.085:0.11,0.5),col,0,-0.34,0,p);p.dir=dir;return p;});
 return g;
}
function spirit(kind){
 if(kind==='hunter'){const g=human(0x6e1f18,0x9a7a62,0xffaa00);part(g,new THREE.ConeGeometry(0.38,0.28,16),0x1c1410,0,1.98,0);return g;}
 if(kind==='mimic')return human(0x39c5bb,0xc99270,0x33ff55);
 const g=new THREE.Group(),dark=kind==='shadow',col=dark?0x07050b:0xcfd8ff,eye=dark?0xff2222:0x223366;
 const look=dark?{}:{transparent:true,opacity:0.65,emissive:0x334466};
 part(g,new THREE.ConeGeometry(0.55,1.7,16,1,true),col,0,1,0,g,{...look,side:THREE.DoubleSide});
 part(g,new THREE.SphereGeometry(0.3,16,12),col,0,1.95,0,g,look);
 for(const s of [-1,1])part(g,new THREE.SphereGeometry(0.055,8,8),eye,s*0.11,2,-0.27,g,{emissive:eye,emissiveIntensity:3});
 return g;
}
let ws,voice,myId,lvl,snap,me,players=new Map(),world=new THREE.Group(),dyn=new Map(),known=new Set();
let pos={x:3,z:3},yaw=0,pitch=0,light=true,battery=100,stamina=100,shake=0,keys={},joy={x:0,y:0};
scene.add(world);
const send=({type,...d})=>{if(!ws)return;
 if(type==='state')ws.volatile.emit(type,d);else if(type==='rtc')ws.emit(type,d);else if(type==='start')ws.emit(type,d.level);else ws.emit('act',{type,...d});};
const say=t=>{$('msg').textContent=t;clearTimeout(say.t);say.t=setTimeout(()=>$('msg').textContent='',4000);};
$('join').onclick=async()=>{
 $('join').hidden=true;voice=new GhostVoice(send);
 if(!await voice.init())$('info').textContent='Mic unavailable. You can still play';
 ws=io();
 ws.on('connect',()=>ws.emit('join',{room:$('room').value,name:$('name').value}));
 ws.on('m',handle);
 ws.on('disconnect',()=>say('Connection lost. Reload the page to rejoin'));
};
$('go').onclick=()=>send({type:'start',level:+$('level').value});
const mat=c=>new THREE.MeshStandardMaterial({color:c});
function box(w,h,d,c,x,y,z,parent=world){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(c));m.position.set(x,y,z);parent.add(m);return m;}
function build(){
 world.clear();dyn.clear();
 const wall=[0x6b4a3a,0x7d9490,0x4d7a5a,0x5a4f63,0x3d5a73,0x6e2f45][lvl.biome],W=lvl.map.length*3;
 scene.fog=new THREE.FogExp2(0x05070d,lvl.fog);scene.background=scene.fog.color;
 const floor=box(W,0.1,W,0x6a5b4c,W/2,-0.05,W/2);tileTex.repeat.set(W/3,W/3);floor.material.map=tileTex;floor.receiveShadow=true;
 const cells=lvl.map.flatMap((r,z)=>r.flatMap((v,x)=>v?[[x,z]]:[])),walls=new THREE.InstancedMesh(new THREE.BoxGeometry(3,3.2,3),mat(wall),cells.length),mx=new THREE.Matrix4();
 cells.forEach(([x,z],i)=>walls.setMatrixAt(i,mx.makeTranslation(x*3,1.6,z*3)));walls.frustumCulled=false;walls.material.map=brickTex;walls.castShadow=walls.receiveShadow=true;world.add(walls);
 lvl.lockers.forEach(l=>box(0.9,2,0.6,0x44515c,l.x,1,l.z));
 box(2,3,0.3,0xc8963e,lvl.exit.x,1.5,lvl.exit.z);
}
function handle(m){
 if(m.type==='welcome'){myId=m.id;voice.ice=m.ice;$('go').hidden=false;}
 if(m.type==='lobby'){
  const all=new Map(m.players.map(p=>[p.id,p]));
  $('info').textContent=m.players.map(p=>`${p.name}: ${ICON[p.role]} ${p.role}`).join('\n');
  for(const id of all.keys())if(id!==myId&&!known.has(id)){known.add(id);if(myId<id)voice.call(id);}
  for(const [id,P] of voice.peers)if(P.dry){P.dry.gain.value=1;P.wet.gain.value=0;}
 }
 if(m.type==='level'){lvl=m.lvl;build();$('menu').style.display='none';snap=me=null;}
 if(m.type==='msg')say(m.text);
 if(m.type==='ask'){const a=prompt(m.text);if(a)send({type:'use',answer:a});}
 if(m.type==='rtc')voice.signal(m.from,m.data);
 if(m.type==='left'){voice.drop(m.id);known.delete(m.id);}
 if(m.type==='hit'&&m.id===myId){shake=1;say('You were hit!');}
 if(m.type==='trip'&&m.id===myId){shake=2.5;say('Dhadaam! You tripped a trap');}
 if(m.type==='lure'){const d=Math.hypot(m.x-pos.x,m.z-pos.z);if(d<20&&'speechSynthesis' in window){const u=new SpeechSynthesisUtterance('Yahan aao, help me');u.volume=1-d/20;speechSynthesis.speak(u);}}
 if(m.type==='shot'&&Math.hypot(m.tx-pos.x,m.tz-pos.z)<12)say('Twang! The hunter is shooting');
 if(m.type==='snap'){
  snap=m;players=new Map(m.players.map(p=>[p.id,p]));
  const first=!me;me=players.get(myId);
  if(me&&(first||me.hidden||!me.alive||Math.hypot(me.x-pos.x,me.z-pos.z)>4))pos={x:me.x,z:me.z};
  for(const id of players.keys())if(id!==myId&&!known.has(id)){known.add(id);if(myId<id)voice.call(id);}
  draw();
 }
}
const COLORS={Hacker:0x39c5bb,Heavy:0xd9822b,Medic:0xe8e8e8,Mystic:0x9b5de5,Scout:0x6ab04c};
function item(key,make){let o=dyn.get(key);if(!o){o=make();world.add(o);dyn.set(key,o);}o.seen=true;return o;}
function body(c){const g=new THREE.Group();box(0.7,1,0.45,c,0,0.8,0,g);box(0.5,0.5,0.5,0xe0ac82,0,1.6,0,g);return g;}
function draw(){
 dyn.forEach(o=>o.seen=false);
 for(const p of snap.players)if(p.id!==myId&&p.alive&&!p.hidden){
  const o=item('p'+p.id,()=>human(COLORS[p.role]));
  if(o.hp>p.hp)o.wob=1.5;o.hp=p.hp;if(!o.to)o.position.set(p.x,0,p.z);o.to=new THREE.Vector3(p.x,0,p.z);o.rotation.y=p.yaw;
 }
 for(const e of snap.enemies){
  const o=item('e'+e.id,()=>spirit(e.kind));
  if(!o.to)o.position.set(e.x,0,e.z);
  else if(Math.hypot(e.x-o.to.x,e.z-o.to.z)>0.02)o.rotation.y=Math.atan2(o.to.x-e.x,o.to.z-e.z);
  o.to=new THREE.Vector3(e.x,0,e.z);
 }
 for(const d of snap.drops)item('d'+d.id,()=>box(0.5,0.3,0.5,0xffdd33,d.x,0.2,d.z));
 for(const t of snap.traps)item('t'+t.x+t.z,()=>box(0.8,0.05,0.8,0x883322,t.x,0.05,t.z));
 for(const f of snap.flares)item('f'+f.x+f.z,()=>{const l=new THREE.PointLight(0xff4422,30,12);l.position.set(f.x,1,f.z);return l;});
 const C={levers:0xcc4444,radio:0x4488ff,wires:0xffaa00,symbols:0xbb66ff,generator:0x55cc55,mirrors:0x99eeff};
 for(const t of snap.tasks)t.nodes.forEach((n,i)=>{
  const o=item(`k${t.id}_${i}`,()=>box(0.45,0.5+i*0.25,0.45,C[t.type],n.x,0.6,n.z));
  o.material.emissive.set(t.done?0x000000:C[t.type]);o.material.emissiveIntensity=0.3;o.rotation.y=n.angle*Math.PI/4;
 });
 dyn.forEach((o,k)=>{if(!o.seen){world.remove(o);dyn.delete(k);}});
}
const ICON={Hacker:'💻',Heavy:'🔧',Medic:'💉',Mystic:'🔔',Scout:'🔦'};
const TOOLICON={Decrypter:'📟',Crowbar:'🔧',Medkit:'💉',SpiritBell:'🔔',FlareGun:'🧨'};
const act=type=>send({type});
const flip=()=>light=!light;
for(const id of ['use','tool','hide','loot'])$(id).onpointerdown=()=>act(id);
$('light').onpointerdown=flip;
onkeydown=e=>{if(e.target.tagName==='INPUT')return;keys[e.code]=true;if(e.repeat)return;const a={KeyE:'use',KeyQ:'tool',KeyH:'hide',KeyG:'loot'}[e.code];if(a)act(a);if(e.code==='KeyF')flip();};
onkeyup=e=>keys[e.code]=false;
const cv=ren.domElement;
const look=(x,y)=>{yaw-=x*0.005;pitch=Math.max(-1.2,Math.min(1.2,pitch-y*0.005));};
let stickId=null,lookId=null,origin,lastT;
const knob=(x,y)=>$('knob').style.transform=`translate(${x*40}px,${y*40}px)`;
cv.onpointerdown=e=>{
 cv.setPointerCapture(e.pointerId);
 if(e.clientX<innerWidth/2&&stickId===null){stickId=e.pointerId;origin={x:e.clientX,y:e.clientY};$('stick').style.left=e.clientX-55+'px';$('stick').style.top=e.clientY-55+'px';}
 else if(lookId===null){lookId=e.pointerId;lastT={x:e.clientX,y:e.clientY};}
};
cv.onpointermove=e=>{
 if(e.pointerId===stickId){const x=(e.clientX-origin.x)/50,y=(e.clientY-origin.y)/50,n=Math.max(1,Math.hypot(x,y));joy={x:x/n,y:y/n};knob(joy.x,joy.y);}
 if(e.pointerId===lookId){look(e.clientX-lastT.x,e.clientY-lastT.y);lastT={x:e.clientX,y:e.clientY};}
};
cv.onpointerup=cv.onpointercancel=e=>{if(e.pointerId===stickId){stickId=null;joy={x:0,y:0};knob(0,0);}if(e.pointerId===lookId)lookId=null;};
const free=(x,z)=>[[-.3,-.3],[.3,-.3],[-.3,.3],[.3,.3]].every(([a,b])=>lvl.map[Math.round((z+b)/3)]?.[Math.round((x+a)/3)]===0);
let last=performance.now(),tick=0;
ren.setAnimationLoop(now=>{
 const dt=Math.min(0.05,(now-last)/1000);last=now;
 if(!me||!lvl)return;
 let f=(keys.KeyW?1:0)-(keys.KeyS?1:0)-joy.y,s=(keys.KeyD?1:0)-(keys.KeyA?1:0)+joy.x;
 const moving=(f||s)&&me.alive&&!me.hidden,sprint=moving&&(keys.ShiftLeft||Math.hypot(joy.x,joy.y)>0.95)&&stamina>0;
 stamina=Math.max(0,Math.min(100,stamina+(sprint?-(me.role==='Scout'?12:25):15)*dt));
 if(moving){
  const n=Math.max(1,Math.hypot(f,s)),v=(sprint?6:3.5)*dt/n;
  const x=pos.x+(-Math.sin(yaw)*f+Math.cos(yaw)*s)*v,z=pos.z+(-Math.cos(yaw)*f-Math.sin(yaw)*s)*v;
  if(free(x,pos.z))pos.x=x;if(free(pos.x,z))pos.z=z;
 }
 battery=Math.max(0,Math.min(100,battery+(light?-0.8:1.5)*dt));
 torch.intensity=light&&battery>0&&me.alive?60:0;
 amb.intensity=(me.role==='Mystic'?1.2:0.35)*(1-0.5*lvl.level/1500);
 shake=Math.max(0,shake-dt*1.5);
 const host=!me.alive&&players.get(me.spectating);
 cam.position.set(host?host.x:pos.x,me.hidden?1:1.6-Math.min(1,shake)*0.5,host?host.z:pos.z);
 cam.rotation.set(pitch,yaw,Math.sin(now/70)*shake*0.2,'YXZ');
 dyn.forEach(o=>{if(o.to){
  const gap=Math.hypot(o.to.x-o.position.x,o.to.z-o.position.z);o.position.lerp(o.to,1-Math.exp(-12*dt));
  o.limbs?.forEach(l=>l.rotation.x=gap>0.04?Math.sin(now/110)*0.7*l.dir:l.rotation.x*0.8);
 }});
 dyn.forEach(o=>{if(o.wob>0){o.wob-=dt;o.rotation.z=Math.sin(now/60)*o.wob*0.6;}});
 if((tick+=dt)>0.1){tick=0;
  send({type:'state',x:pos.x,z:pos.z,yaw,sprint,light:light&&battery>0,mic:voice.level});
  voice.update(me,players);
  const t=snap.tasks,left=t.filter(x=>!x.done).length;
  $('hp').style.width=me.hp+'%';
  $('hud').textContent=`HP ${me.hp}/100   Level ${lvl.level}: ${lvl.biomeName}\n${ICON[me.role]} ${me.role}   ${TOOLICON[me.tool]||'✋'} ${me.tool||'no tool'} (${me.charges})\nTasks ${t.length-left}/${t.length}   Battery ${battery|0}${me.alive?'':'\n👻 Watching '+(players.get(me.spectating)?.name||'nobody')}${me.hidden?'\nHidden':''}`;
  $('use').textContent=me.alive?'Interact/Task':'Watch next';
 }
 ren.render(scene,cam);
});
