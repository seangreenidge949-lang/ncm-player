#!/usr/bin/env node
'use strict';
const { execFile } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const NCM = path.join(HOME, '.config/ncm-cli');
const QFILE = path.join(NCM, 'queue.json');
const DSOCK = path.join(NCM, 'player-daemon.sock');
const MSOCK = path.join(NCM, 'mpv.sock');
const W = 46, BW = 10;
const RT = 2, RB = 4, RS = 6;
const E = '\x1b';

const at=(r,c)=>`${E}[${r};${c}H`, cl=`${E}[2K`;
const bo=s=>`${E}[1m${s}${E}[0m`, dm=s=>`${E}[2m${s}${E}[0m`;
const cy=s=>`${E}[36m${s}${E}[0m`, rd=s=>`${E}[31m${s}${E}[0m`;
const bN=s=>`${E}[48;5;237m${E}[97m${s}${E}[0m`;
const bG=s=>`${E}[42m${E}[30m${s}${E}[0m`;
const bY=s=>`${E}[43m${E}[30m${s}${E}[0m`;

const S={st:'stopped',song:'',art:'',prog:'',loop:false,load:true,ready:false,d:[],idx:0,n:0};
let skip=0;

const BTNS=[{a:'prev',c:2},{a:'toggle',c:13},{a:'next',c:24},{a:'loop',c:35}];
function lbl(a){
  if(a==='prev')return' << PREV ';
  if(a==='toggle')return S.st==='playing'?'  PAUSE  ':' >> PLAY ';
  if(a==='next')return' NEXT >> ';
  if(a==='loop')return S.loop?' LOOP [x]':' LOOP [ ]';
}
function hit(x){for(const b of BTNS)if(x>=b.c&&x<b.c+BW)return b.a;return null;}

function render(){
  let o=at(RT,3)+cl;
  if(S.load)o+=`  ${bo('~')} ${dm('Loading...')}`;
  else if(S.song)o+=`  ${bo('~')} ${cy(`${S.song} - ${S.art}`)}`;
  else if(S.d.length){const s=S.d[S.idx]||S.d[0];o+=`  ${bo('~')} ${dm(`${s.name} - ${s.art}  (PLAY)`)}`;}
  else o+=`  ${bo('~')} ${rd('No songs')}`;
  o+=at(RB,1)+cl;
  for(const b of BTNS){
    const l=lbl(b.a).padEnd(BW).slice(0,BW);
    o+=at(RB,b.c)+((b.a==='loop'&&S.loop)?bY:(b.a==='toggle'&&S.st==='playing')?bG:bN)(l);
  }
  o+=at(RS,3)+cl;
  const ic=S.st==='playing'?'>>':S.st==='paused'?'||':'--';
  const tx=S.st==='playing'?'Playing':S.st==='paused'?'Paused':'Ready';
  o+=`  ${dm(`${ic} ${tx}${S.prog?'  '+S.prog:''}${S.n>0?'  ['+( S.idx+1)+'/'+S.n+']':''}${S.loop?'  | Loop':''}`)}`;
  o+=at(RS+1,3)+cl+`  ${dm('Space:play/pause  <-/->:prev/next  l:loop  q:quit')}`;
  process.stdout.write(o);
}

// ── IPC to daemon socket (~1ms) ─────────────────────────
function daemon(cmd){
  return new Promise(r=>{
    if(!fs.existsSync(DSOCK))return r(null);
    const c=net.createConnection(DSOCK,()=>c.write(JSON.stringify({command:cmd})+'\n'));
    let b='';c.on('data',d=>b+=d);c.on('end',()=>{try{r(JSON.parse(b));}catch{r(null);}});
    c.on('error',()=>r(null));setTimeout(()=>{c.end();r(null);},2000);
  });
}

// ── IPC to mpv socket (~1ms) ────────────────────────────
function mpv(cmd){
  return new Promise(r=>{
    if(!fs.existsSync(MSOCK))return r(null);
    const c=net.createConnection(MSOCK,()=>c.write(JSON.stringify(cmd)+'\n'));
    let b='';c.on('data',d=>{b+=d;if(b.includes('\n')){c.end();}});
    c.on('end',()=>{try{const lines=b.trim().split('\n');r(JSON.parse(lines[0]));}catch{r(null);}});
    c.on('error',()=>r(null));setTimeout(()=>{c.end();r(null);},2000);
  });
}

// ── ncm-cli (slow, only for API calls) ──────────────────
function ncm(args){
  return new Promise(r=>{
    execFile('ncm-cli',[...args,'--output','json'],{encoding:'utf8',timeout:10000},(e,out)=>{
      if(e||!out)return r(null);try{r(JSON.parse(out));}catch{r(null);}
    });
  });
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}

// ── Keep daemon alive (ping every 15s) ──────────────────
function keepAlive(){
  // Send a no-op command to reset daemon's 30s inactivity timer
  // "ping" is unknown but the connection itself keeps daemon alive
  daemon('ping').catch(()=>{});
}

// ── Startup ─────────────────────────────────────────────
async function startup(){
  S.load=true;render();

  const res=await ncm(['recommend','daily','--limit','30']);
  if(res?.code===200&&Array.isArray(res.data)){
    S.d=res.data.map(s=>({eid:s.id,oid:s.originalId,name:s.name,
      art:(s.artists||[]).map(a=>a.name).join(', ')||'?'}));
    S.n=S.d.length;
  }
  if(!S.d.length){S.load=false;render();return;}

  // Show first song immediately
  S.song=S.d[0].name;S.art=S.d[0].art;S.idx=0;S.load=false;render();

  // Play first song (starts daemon + mpv)
  let r2=await ncm(['play','--song','--encrypted-id',S.d[0].eid,'--original-id',String(S.d[0].oid)]);
  if(!r2?.success){await sleep(3000);r2=await ncm(['play','--song','--encrypted-id',S.d[0].eid,'--original-id',String(S.d[0].oid)]);}

  // Wait for mpv to be ready
  for(let i=0;i<10;i++){if(fs.existsSync(MSOCK))break;await sleep(500);}

  S.st='playing';S.ready=true;render();

  // Start keepalive
  setInterval(keepAlive,15000);

  // Queue rest in background (non-blocking)
  queueRest();
}

async function queueRest(){
  for(let i=1;i<S.d.length;i++){
    await ncm(['queue','add','--encrypted-id',S.d[i].eid,'--original-id',String(S.d[i].oid)]);
  }
  S.n=S.d.length;render();
}

// ── Actions ─────────────────────────────────────────────
async function doToggle(){
  if(!S.ready)return;
  if(S.st==='playing'){
    await mpv({command:['set_property','pause',true]});
    S.st='paused';
  }else{
    await mpv({command:['set_property','pause',false]});
    S.st='playing';
  }
  render();
}

async function doNext(){
  if(!S.ready)return;
  skip=Date.now()+3000;
  const r=await daemon('next');
  if(r?.ok){
    S.st='playing';
    // Wait a beat for mpv to load the new track, then read real title
    setTimeout(async()=>{
      const t=await mpv({command:['get_property','media-title']});
      if(t?.data){
        const m=String(t.data).match(/^(.+?)\s*-\s*(.+)$/);
        if(m){S.song=m[1].trim();S.art=m[2].trim();}
        else{S.song=String(t.data);S.art='';}
      }
      skip=0;render();
    },500);
  }
  render();
}

async function doPrev(){
  if(!S.ready)return;
  skip=Date.now()+3000;
  const r=await daemon('prev');
  if(r?.ok){
    S.st='playing';
    setTimeout(async()=>{
      const t=await mpv({command:['get_property','media-title']});
      if(t?.data){
        const m=String(t.data).match(/^(.+?)\s*-\s*(.+)$/);
        if(m){S.song=m[1].trim();S.art=m[2].trim();}
        else{S.song=String(t.data);S.art='';}
      }
      skip=0;render();
    },500);
  }
  render();
}

function doLoop(){
  try{const q=JSON.parse(fs.readFileSync(QFILE,'utf8'));
    q.mode=q.mode==='loop'?'sequential':'loop';
    fs.writeFileSync(QFILE,JSON.stringify(q,null,2));
    S.loop=q.mode==='loop';render();
  }catch{}
}

// ── Poll (background sync via mpv IPC) ──────────────────
async function pollState(){
  // Use mpv IPC for fast status (not CLI)
  const [paused,title,pos,dur]=await Promise.all([
    mpv({command:['get_property','pause']}),
    mpv({command:['get_property','media-title']}),
    mpv({command:['get_property','time-pos']}),
    mpv({command:['get_property','duration']}),
  ]);

  if(paused?.error==='success'){
    S.st=paused.data?'paused':'playing';
  }
  if(title?.error==='success'&&title.data&&Date.now()>skip){
    const m=String(title.data).match(/^(.+?)\s*-\s*(.+)$/);
    if(m){S.song=m[1].trim();S.art=m[2].trim();}
  }
  if(pos?.error==='success'&&dur?.error==='success'){
    const fmt=s=>{const m=Math.floor(s/60),sec=Math.floor(s%60);return m+':'+String(sec).padStart(2,'0');};
    S.prog=fmt(pos.data||0)+' / '+fmt(dur.data||0);
  }
  try{S.loop=JSON.parse(fs.readFileSync(QFILE,'utf8')).mode==='loop';}catch{}
  render();
}

// ── Input ───────────────────────────────────────────────
function onInput(d){
  const s=d.toString();
  const mm=s.match(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/);
  if(mm){if(+mm[1]===0&&mm[4]==='M'&&+mm[3]===RB){
    const a=hit(+mm[2]);
    if(a==='prev')doPrev();else if(a==='toggle')doToggle();
    else if(a==='next')doNext();else if(a==='loop')doLoop();
  }return;}
  if(s==='q'||s==='\x03'){bye();process.exit(0);}
  if(s===' ')doToggle();
  if(s==='\x1b[D')doPrev();
  if(s==='\x1b[C')doNext();
  if(s==='l')doLoop();
}

let done=false;
function bye(){if(done)return;done=true;
  process.stdout.write(`${E}[?1000l${E}[?1006l${E}[?25h${E}[2J${E}[0m`);
  try{process.stdin.setRawMode(false);}catch{}}
process.on('SIGINT',()=>{bye();process.exit(0);});
process.on('SIGTERM',()=>{bye();process.exit(0);});
process.on('exit',bye);

if(!process.stdin.isTTY){console.error('node ~/.claude/skills/ncm-player/scripts/ncm-player.js');process.exit(1);}
process.stdout.write(`${E}[2J${E}[?25l${E}[?1000h${E}[?1006h`);
process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',onInput);
process.stdout.write(at(1,1)+dm('-'.repeat(W)));
process.stdout.write(at(RS+2,1)+dm('-'.repeat(W)));
render();startup();setInterval(pollState,1500);
