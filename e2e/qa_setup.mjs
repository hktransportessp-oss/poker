// Cria uma mesa com N jogadores: N-1 robôs + o usuário "Humano" (que entra pelo navegador).
import { createRequire } from 'node:module';
const WebSocket = createRequire(import.meta.url)('../backend/node_modules/ws');
const N=+process.argv[2]||6, PORT=process.argv[3]||3000, SUF=process.argv[4]||'';
const API=`http://localhost:${PORT}/api`,H={'content-type':'application/json'};
const post=(p,b)=>fetch(API+p,{method:'POST',headers:H,body:JSON.stringify(b)}).then(r=>r.json());
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const adm=(await post('/login',{username:'Dono',password:'senhaAdmin1'})).token;
let room=(await post('/admin/rooms',{token:adm})).rooms.find(r=>r.name==='Mobile');
if(!room) room=(await post('/admin/room-create',{token:adm,name:'Mobile'})).room;
const AVS=['mulher','homem','neutro'];let avi=0;
async function mk(n){await post('/register',{username:n,password:'senha12345',avatar:n.startsWith('Humano')?'homem':AVS[avi++%3]});
 const u=(await post('/admin/users',{token:adm})).users.find(x=>x.username===n);
 // aprova sempre: com aprovação automática a conta nasce aprovada, mas sem acesso à sala Mobile
 await post('/admin/approve',{token:adm,userId:u.id,roomIds:[room.id]});
 return (await post('/login',{username:n,password:'senha12345'})).token;}
await mk('Humano'+SUF);
const bots=[];
for(let i=1;i<N;i++){
  const t=await mk('Bot'+SUF+i);const w=new WebSocket(`ws://localhost:${PORT}`);const b={w,i,msgs:[]};bots.push(b);
  w.on('message',d=>{const m=JSON.parse(d);b.msgs.push(m);
    if(m.type==='gameState'&&m.state.currentPlayerId===b.id&&m.state.handInProgress){
      const me=m.state.players.find(p=>p.id===b.id);const need=m.state.currentBet-(me?.currentBet||0);
      setTimeout(()=>w.send(JSON.stringify({type:'action',action:need>0?'call':'check'})),700);}
    if(m.type==='joined')b.id=m.playerId;});
  await new Promise(r=>w.on('open',r));w.send(JSON.stringify({type:'join',token:t}));await sleep(250);
  w.send(JSON.stringify({type:'selectRoom',roomId:room.id}));await sleep(200);
  if(i===1){w.send(JSON.stringify({type:'createLobby',settings:{name:'Mesa Mobile'+SUF,mode:'tournament',startingChips:1000,smallBlind:10,bigBlind:20}}));await sleep(400);}
  else{const l=bots[0].msgs.filter(m=>m.type==='lobbyCreated').pop();w.send(JSON.stringify({type:'joinLobby',lobbyId:l.lobbyId}));await sleep(250);}
  w.send(JSON.stringify({type:'sitIn'}));await sleep(200);
}
console.log('PRONTO',N);
// os robôs ficam "prontos" só depois que o humano pedir (ver teste); aqui já marcam pronto
import fs from 'fs';
const go='/tmp/go'+SUF;try{fs.unlinkSync(go)}catch{}
while(!fs.existsSync(go))await sleep(300);
for(const b of bots){b.w.send(JSON.stringify({type:'ready'}));await sleep(100);}
console.log('GO');
setInterval(()=>{},1000);
