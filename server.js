import express from 'express';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {Server} from 'socket.io';
const ROLES={
 Hacker:{tool:'Decrypter',color:0x39c5bb},Heavy:{tool:'Crowbar',color:0xd9822b},
 Medic:{tool:'Medkit',color:0xe8e8e8},Mystic:{tool:'SpiritBell',color:0x9b5de5},
 Scout:{tool:'FlareGun',color:0x6ab04c}};
function assignRole(g,p){
 const used=[...g.players.values()].map(q=>q.role),count=r=>used.filter(u=>u===r).length;
 const names=Object.keys(ROLES),low=Math.min(...names.map(count));
 const open=names.filter(r=>count(r)===low);
 p.role=open[Math.random()*open.length|0];p.tool=ROLES[p.role].tool;p.charges=3;
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function damage(g,p,amount){
 if(!p.alive)return;
 if(p.role==='Heavy')amount*=0.8;
 p.hp=Math.max(0,p.hp-Math.round(amount));
 g.event({type:'hit',id:p.id});
 if(p.hp>0)return;
 p.alive=false;p.hidden=false;
 if(p.tool){g.drops.push({id:g.nextId++,tool:p.tool,charges:p.charges,x:p.x,z:p.z});p.tool=null;}
 spectateNext(g,p);
 for(const q of g.players.values())if(!q.alive&&q.spectating===p.id)spectateNext(g,q);
}
function spectateNext(g,p){
 const a=[...g.players.values()].filter(q=>q.alive);
 p.spectating=a.length?a[(a.findIndex(q=>q.id===p.spectating)+1)%a.length].id:null;
}
function pickup(g,p){
 const i=g.drops.findIndex(d=>dist(d,p)<2);
 if(i<0)return false;
 const [d]=g.drops.splice(i,1);
 if(p.tool)g.drops.push({id:g.nextId++,tool:p.tool,charges:p.charges,x:p.x,z:p.z});
 p.tool=d.tool;p.charges=d.charges; // passive skill stays with the role
 return true;
}
function heal(g,p){
 if(p.tool!=='Medkit'||p.charges<1)return;
 const t=[...g.players.values()].filter(q=>q.alive&&q.hp<100&&dist(p,q)<3).sort((a,b)=>a.hp-b.hp)[0];
 if(t){t.hp=Math.min(100,t.hp+35);p.charges--;}
}
const T=3; // metres per tile
const BIOMES=['Abandoned Haveli','Cursed Hospital','Bio-Lab','Ghost Train','Submerged Bunker','Nightmare Realm'];
const TYPES=['levers','keypad','wires','symbols','generator','mirrors'];
function rng(s){return()=>{s=(s+0x6D2B79F5)|0;let t=Math.imul(s^s>>>15,1|s);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296;};}
function generateLevel(level){
 level=Math.max(1,Math.min(1500,level|0));
 const k=(level-1)/1499,R=rng(level*7919),n=10+Math.round(k*8),W=n*2+1;
 const map=Array.from({length:W},()=>Array(W).fill(1));
 const stack=[[1,1]];map[1][1]=0;
 while(stack.length){
  const [x,z]=stack.at(-1);
  const next=[[2,0],[-2,0],[0,2],[0,-2]].filter(([a,b])=>map[z+b]?.[x+a]===1&&x+a>0&&x+a<W-1&&z+b>0&&z+b<W-1);
  if(!next.length){stack.pop();continue;}
  const [a,b]=next[R()*next.length|0];
  map[z+b/2][x+a/2]=0;map[z+b][x+a]=0;stack.push([x+a,z+b]);
 }
 // early levels get more loops (easier); late levels stay maze-like
 for(let z=1;z<W-1;z++)for(let x=1;x<W-1;x++)if((x+z)%2&&R()<0.3-0.22*k)map[z][x]=0;
 const free=[];
 for(let z=1;z<W-1;z+=2)for(let x=1;x<W-1;x+=2)if(x+z>6)free.push({x:x*T,z:z*T});
 free.sort(()=>R()-.5);
 let c=0;const spot=()=>({...free[c++%free.length]});
 const tasks=[];const count=20+Math.round(k*5);
 for(let i=0;i<count;i++){
  const type=TYPES[i%TYPES.length];
  const size={levers:2,keypad:2,wires:2,symbols:3,generator:2,mirrors:2}[type];
  tasks.push({id:i,type,done:false,step:0,code:100+(R()*900|0),
   nodes:Array.from({length:size},()=>({...spot(),by:null,at:0,angle:0,goal:1+(R()*3|0)}))});
 }
 const lockers=Array.from({length:8},spot),spawns=Array.from({length:1+Math.round(k*7)},spot);
 return{level,biome:Math.floor((level-1)/250),biomeName:BIOMES[Math.floor((level-1)/250)],map,tasks,lockers,spawns,
  exit:{x:(W-2)*T,z:(W-2)*T},speed:2+k*2.2,fog:0.05+k*0.06};
}
function interact(g,p,answer){
 for(const t of g.lvl.tasks){
  if(t.done)continue;
  const i=t.nodes.findIndex(n=>dist(n,p)<2);
  if(i<0)continue;
  const n=t.nodes[i],now=Date.now();
  const alive=[...g.players.values()].filter(q=>q.alive);
  const need=Math.min(2,alive.length); // solo testing stays possible
  if(t.type==='levers'||t.type==='wires'){
   n.by=p.id;n.at=now;
   const on=t.nodes.filter(m=>now-m.at<(p.role==='Hacker'?12000:8000));
   const who=new Set(on.map(m=>m.by));
   const roles=new Set([...who].map(id=>g.players.get(id)?.role));
   t.done=on.length===2&&who.size>=need&&(t.type!=='wires'||roles.size>=need||new Set(alive.map(q=>q.role)).size<2);
   g.tell(p,t.done?'Task complete':t.type==='wires'?'A different role must cut the other wire':'Pull the other lever now');
  }else if(t.type==='symbols'){
   if(i===t.step){t.step++;t.done=t.step===3;g.tell(p,`Symbol ${t.step}/3`);}
   else{t.step=0;g.tell(p,'Wrong order. Start at symbol 1');}
  }else if(t.type==='generator'){
   if(i===0){t.carrier=p.id;g.tell(p,'Fuel can picked up. Take it to the generator');}
   else if(t.carrier===p.id)t.done=true;
   else g.tell(p,'Bring the fuel can first');
  }else if(t.type==='keypad'){
   if(i===0)g.tell(p,`Keypad code is ${t.code}. Tell your team`);
   else if(p.tool==='Decrypter'||p.role==='Hacker'||Number(answer)===t.code)t.done=true;
   else g.ask(p,'Enter keypad code');
  }else{
   n.angle=(n.angle+1)%4;
   t.done=t.nodes.every(m=>m.angle===m.goal);
   g.tell(p,n.angle===n.goal?'Mirror aligned':'Mirror turned');
  }
  return true;
 }
 return false;
}
const KINDS=['sound','mimic','hunter','shadow'];
const spawnEnemies=l=>l.spawns.map((s,i)=>({id:i,kind:KINDS[i%4],...s,cool:3,goal:null,trap:8,frozen:false}));
const open=(m,x,z)=>m[Math.round(z/T)]?.[Math.round(x/T)]===0;
function sees(m,a,b){const n=Math.ceil(dist(a,b));for(let i=1;i<n;i++)if(!open(m,a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false;return true;}
function nextStep(m,a,b){ // BFS from target back to enemy
 const s=[Math.round(a.x/T),Math.round(a.z/T)],e=[Math.round(b.x/T),Math.round(b.z/T)];
 const q=[e],seen=new Set([e+'']);
 while(q.length){
  const [x,z]=q.shift();
  for(const [i,j] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const c=[x+i,z+j];
   if(c[0]===s[0]&&c[1]===s[1])return{x:x*T,z:z*T};
   if(m[c[1]]?.[c[0]]===0&&!seen.has(c+'')){seen.add(c+'');q.push(c);}
  }
 }
 return b;
}
const lit=(m,p,e)=>p.light&&dist(p,e)<12&&sees(m,p,e)&&((e.x-p.x)*-Math.sin(p.yaw)+(e.z-p.z)*-Math.cos(p.yaw))/(dist(p,e)||1)>0.85;
function updateEnemies(g,dt){
 const m=g.lvl.map,alive=[...g.players.values()].filter(p=>p.alive);
 for(const e of g.enemies){
  e.cool-=dt;
  e.frozen=e.kind==='shadow'&&(alive.some(p=>lit(m,p,e))||g.flares.some(f=>dist(f,e)<8));
  if(e.frozen)continue;
  let target=null,best=1e9;
  for(const p of alive){
   const d=dist(p,e),loud=p.mic*30+(p.moving?(p.role==='Medic'?3:p.sprint?14:8):0);
   // hiding spot check: a hidden player is found only if noisy and very close
   if(p.hidden&&!(d<2&&p.mic>0.15))continue;
   const heard=d<loud*(e.kind==='sound'?1.8:0.8);
   const seen=e.kind!=='sound'&&d<9&&sees(m,e,p);
   if((heard||seen)&&d<best){best=d;target=p;}
  }
  if(target)e.goal={x:target.x,z:target.z};
  if(e.kind==='mimic'&&e.cool<=0&&!target){e.cool=9;g.event({type:'lure',x:e.x,z:e.z});}
  if(e.kind==='hunter'){
   if((e.trap-=dt)<=0){e.trap=12;g.traps.push({x:e.x,z:e.z,arm:2});if(g.traps.length>12)g.traps.shift();}
   if(target&&best>3&&best<11&&e.cool<=0&&sees(m,e,target)){e.cool=4;g.event({type:'shot',x:e.x,z:e.z,tx:target.x,tz:target.z});damage(g,target,25);}
  }
  if(target&&best<1.4&&e.cool<=0){e.cool=2.5;damage(g,target,25+Math.random()*15);continue;}
  if(!e.goal||dist(e,e.goal)<0.5){const c=()=>(1+2*(Math.random()*(m.length-1)/2|0))*T;e.goal={x:c(),z:c()};}
  const w=nextStep(m,e,e.goal),d=dist(e,w)||1,v=Math.min(d,g.lvl.speed*(target?1.2:0.7)*dt);
  e.x+=(w.x-e.x)/d*v;e.z+=(w.z-e.z)/d*v;
 }
 for(const t of g.traps){
  t.arm-=dt;
  const p=t.arm<=0&&alive.find(p=>dist(p,t)<0.8);
  if(p){t.used=true;damage(g,p,25);g.event({type:'trip',id:p.id});}
 }
 g.traps=g.traps.filter(t=>!t.used);
}
const MIN=Number(process.env.MIN_PLAYERS||1),PORT=process.env.PORT||3000;
const app=express(),server=http.createServer(app),io=new Server(server);
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)),'public')));
const rooms=new Map();
const ice=[{urls:'stun:stun.l.google.com:19302'}];
if(process.env.TURN_URL)ice.push({urls:process.env.TURN_URL.split(','),username:process.env.TURN_USER,credential:process.env.TURN_PASS});
const send=(p,o)=>p.socket.emit('m',o);
const newRoom=()=>({players:new Map(),nextId:1,level:1,started:false,
 event(o){for(const p of this.players.values())send(p,o);},
 tell:(p,text)=>send(p,{type:'msg',text}),ask:(p,text)=>send(p,{type:'ask',text})});
const reset=(p,i)=>Object.assign(p,{hp:100,alive:true,hidden:false,spectating:null,tool:ROLES[p.role].tool,charges:3,x:3+(i%3)*.5,z:3+(i/3|0)*.5});
function start(g,level){
 g.level=level;g.lvl=generateLevel(level);g.enemies=spawnEnemies(g.lvl);g.drops=[];g.traps=[];g.flares=[];g.started=true;
 [...g.players.values()].forEach(reset);
 g.event({type:'level',lvl:g.lvl});
}
io.on('connection',socket=>{
 let g,p,code;
 socket.on('join',d=>{
  if(p)return;
  code=String(d?.room||'haveli').toLowerCase().slice(0,12);
  g=rooms.get(code)||newRoom();rooms.set(code,g);
  if(g.players.size>=8)return socket.emit('m',{type:'msg',text:'Room is full (8 players)'});
  p={socket,id:socket.id,name:String(d?.name||'Player').slice(0,12),x:3,z:3,yaw:0,mic:0};
  assignRole(g,p);reset(p,g.players.size);g.players.set(p.id,p);
  send(p,{type:'welcome',id:p.id,ice,role:p.role});
  if(g.started)send(p,{type:'level',lvl:g.lvl});
 });
 socket.on('rtc',m=>{const t=g?.players.get(m?.to);if(t)t.socket.emit('m',{type:'rtc',from:p.id,data:m.data});});
 socket.on('start',level=>{if(p&&!g.started&&g.players.size>=MIN)start(g,Number(level)||1);});
 socket.on('state',m=>{
  if(!p||!g.started||!m)return;
  p.mic=+m.mic||0;p.yaw=+m.yaw||0;p.light=!!m.light;p.sprint=!!m.sprint;
  if(!p.alive||p.hidden)return;
  const x=+m.x,z=+m.z;
  if(g.lvl.map[Math.round(z/3)]?.[Math.round(x/3)]===0&&dist(p,{x,z})<3){p.moving=dist(p,{x,z})>0.05;p.x=x;p.z=z;}
 });
 socket.on('act',m=>{
  if(!p||!g.started||!m)return;
  if(!p.alive){if(m.type==='use')spectateNext(g,p);return;}
  if(m.type==='hide'){
   if(p.hidden)p.hidden=false;
   else if(g.lvl.lockers.some(l=>dist(l,p)<2)){p.hidden=true;p.moving=false;}
   else g.tell(p,'No locker close by');
   return;
  }
  if(p.hidden)return;
  if(m.type==='loot'&&!pickup(g,p))g.tell(p,'No dropped tool close by');
  if(m.type==='use'){
   if(interact(g,p,m.answer))return;
   if(dist(p,g.lvl.exit)<2.5){
    if(g.lvl.tasks.every(t=>t.done))start(g,Math.min(1500,g.level+1));
    else g.tell(p,'Gate locked. Finish all tasks');
   }
  }
  if(m.type==='tool'){
   if(p.tool==='Medkit')heal(g,p);
   else if(p.tool==='FlareGun'&&p.charges>0){p.charges--;g.flares.push({x:p.x-Math.sin(p.yaw)*4,z:p.z-Math.cos(p.yaw)*4,t:10});}
   else if(p.tool==='Crowbar'){for(const e of g.enemies)if(dist(e,p)<3)e.cool=5;g.tell(p,'Whack!');}
   else if(p.tool==='SpiritBell')g.tell(p,`Nearest spirit: ${Math.round(Math.min(...g.enemies.map(e=>dist(e,p))))} m`);
   else if(p.tool==='Decrypter'){const t=g.lvl.tasks.find(t=>!t.done);if(t)g.tell(p,`Next: ${t.type} at ${Math.round(dist(p,t.nodes[0]))} m`);}
  }
 });
 socket.on('disconnect',()=>{
  if(!p)return;
  g.players.delete(p.id);g.event({type:'left',id:p.id});
  if(g.started)for(const q of g.players.values())if(q.spectating===p.id)spectateNext(g,q);
  if(!g.players.size)rooms.delete(code);
 });
});
setInterval(()=>{
 for(const g of rooms.values()){
  const list=[...g.players.values()].map(({socket,...p})=>p);
  if(!g.started){g.event({type:'lobby',players:list});continue;}
  updateEnemies(g,0.1);
  g.flares=g.flares.filter(f=>(f.t-=0.1)>0);
  g.event({type:'snap',players:list,enemies:g.enemies,drops:g.drops,traps:g.traps,flares:g.flares,tasks:g.lvl.tasks});
  if(list.length&&list.every(p=>!p.alive)){g.event({type:'msg',text:'Everyone died. Restarting level'});start(g,g.level);}
 }
},100);
server.listen(PORT,'0.0.0.0',()=>console.log('Running on port '+PORT));
