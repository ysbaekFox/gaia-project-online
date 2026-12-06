import {replayFromHistory} from '../src/game/replay.ts';
import {AccountStore,AccessError,accountStorePath} from './accounts.ts';
import {accountHttp} from './account-http.ts';
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,extname,sep} from 'node:path';
import {createRoom,joinRoom,startRoom,roomView,applyRoomCommand,controlAiRoom,migrateRoom,isRoomHost} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {createAiScheduler} from './ai-scheduler.ts';
import type {AiRunner} from './ai-scheduler.ts';
import type {AiSettings} from '../src/ai/types.ts';
import {pinAiProfile} from './ai-profile.ts';
import {saveCompletedStates} from './completed-states.ts';
import {saveHumanGame,startHumanPractice} from './human-games.ts';
import type {FixedSetup} from './fixed-setup.ts';
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export function createRoomServer({file=resolve(process.env.ROOM_STORE??'.local/rooms.json'),dist=resolve('dist'),accountFile=accountStorePath(file),publicOrigin=process.env.PUBLIC_ORIGIN,factionBidding=true,aiDelayMs=1800,aiSelfPlayDelayMs=aiDelayMs,aiRunner,aiConcurrency=2,aiProfile,fixedHumanSetup,humanGamesDir}:{file?:string;dist?:string;accountFile?:string;publicOrigin?:string;factionBidding?:boolean;aiDelayMs?:number;aiSelfPlayDelayMs?:number;aiRunner?:AiRunner;aiConcurrency?:number;aiProfile?:Omit<AiSettings,'seed'>;fixedHumanSetup?:FixedSetup;humanGamesDir?:string}={}){
 const accounts=new AccountStore(accountFile),authorize=accountHttp(accounts,publicOrigin);
 const requireAdmin=(role:string)=>{if(role!=='admin')throw new AccessError(403,'AI 모드는 관리자만 사용할 수 있습니다.');};
 const rooms=new Map<string,Room>((existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[]).map(([id,room]:[string,Room])=>[id,migrateRoom(room)]));
 for(const room of rooms.values())if(room.ai&&!accounts.isAdmin(room.members.find(m=>isRoomHost(room,m))?.accountId))room.ai={...room.ai,paused:true};
 const scheduler=createAiScheduler({getRoom:id=>{const r=rooms.get(id);return r?.ai&&!accounts.isAdmin(r.members.find(m=>isRoomHost(r,m))?.accountId)?undefined:r;},saveRoom:save,delayMs:aiDelayMs,selfPlayDelayMs:aiSelfPlayDelayMs,runner:aiRunner,concurrency:aiConcurrency});
 function accountNames(room:Room):Room {
  const members=room.members.map(m=>({...m,nickname:(m.accountId?accounts.get(m.accountId)?.username:undefined)??m.nickname}));
  return {...room,members,seats:room.seats?.map(s=>s.controller==='human'?{...s,nickname:members.find(m=>m.playerId===s.playerId)?.nickname??s.nickname}:s)};
 }
 function view(room:Room,credential:string){const out=roomView(accountNames(room),credential);out.aiThinking=scheduler.thinking(room.id);const error=scheduler.storageError(room.id);if(error&&out.ai)out.ai={...out.ai,paused:true,failure:{code:'persistence-error',message:error,revision:room.revision}};return out;}
 function save(room:Room){
  room=accountNames(room);
  if(room.record?.status==='completed'){const game=aiMatchExport(room);saveCompletedStates(game,resolve(dirname(file),'completed-states'));if(game.record.source==='human-ai')saveHumanGame(game,humanGamesDir??resolve(dirname(file),'human-games'));}
  const next=new Map(rooms);next.set(room.id,room);mkdirSync(dirname(file),{recursive:true});
  writeFileSync(`${file}.tmp`,JSON.stringify([...next]),{mode:0o600});renameSync(`${file}.tmp`,file);rooms.set(room.id,room);
  scheduler.notify(room.id);
 }
 const server=createServer(async(req,res)=>{
  const reply=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  try{
   const url=new URL(req.url??'/', 'http://localhost');

   if(url.pathname.startsWith('/api/')){
    let body:any={};
    if(req.method==='POST'){
     let raw='';for await(const chunk of req){raw+=chunk.toString();if(Buffer.byteLength(raw)>131072){reply(413,{error:'요청이 너무 큽니다.'});return;}}
     body=JSON.parse(raw||'{}');if(!body||typeof body!=='object')throw new Error('잘못된 요청입니다.');
    }
    const account=await authorize(req,res,url.pathname,body,reply);if(!account)return;
   if(req.method==='GET'&&url.pathname==='/api/ai'){requireAdmin(account.role);reply(200,{modelVersion:aiProfile?.search?.valueModelVersion??null,...(fixedHumanSetup?{practice:{seed:fixedHumanSetup.seed,mode:fixedHumanSetup.initialState.map.rulesMode,count:fixedHumanSetup.initialState.players.length}}:{})});return;}
    if(req.method==='POST'&&url.pathname==='/api/rooms'){
     if(body.aiMode&&body.aiMode!=='none')requireAdmin(account.role);
     if(body.factionBidding!==undefined&&typeof body.factionBidding!=='boolean')throw new Error('종족 비딩 진행 여부를 선택하세요.');
     if(rooms.size>=1000)throw new Error('생성 가능한 방 수를 초과했습니다.');
     let id:string;do{id=randomBytes(4).toString('hex');}while(rooms.has(id));
     const token=randomBytes(32).toString('hex'),room=pinAiProfile(createRoom(id,account.username,hash(token),body.mode,body.count,body.solo??false,body.aiMode??'none'),aiProfile);room.factionBidding=body.factionBidding??factionBidding;room.members[0].accountId=account.id;save(room);
     reply(201,{token,room:view(room,hash(token))});return;
    }
    const match=url.pathname.match(/^\/api\/rooms\/([a-f0-9]{8})(?:\/(join|start|command|ai-control|record))?$/);
    if(!match){reply(404,{error:'없는 주소입니다.'});return;}
    let room=rooms.get(match[1]);if(!room){reply(404,{error:'방을 찾을 수 없습니다.'});return;}
    if(req.method==='POST'&&match[2]==='join'){
     const token=randomBytes(32).toString('hex'),existing=room.members.find(m=>m.accountId===account.id);
     const next=existing?{...room,members:room.members.map(m=>m===existing?{...m,nickname:account.username,credential:hash(token)}:m)}:joinRoom(room,account.username,hash(token));
     if(!existing)next.members[next.members.length-1].accountId=account.id;save(next);reply(200,{token,room:view(next,hash(token))});return;
    }
    const token=req.headers.authorization?.replace(/^Bearer /,'')??'';
    if(!/^[a-f0-9]{64}$/.test(token)){reply(401,{error:'방에 먼저 참가하세요.'});return;}
    const credential=hash(token),member=room.members.find(m=>m.credential===credential);
    if(!member)throw new AccessError(403,'방 접속 정보가 올바르지 않습니다.');
    if(!member.accountId){
     if(account.role!=='admin')throw new AccessError(403,'이전 방은 관리자가 복구해야 합니다.');
     room={...room,members:room.members.map(m=>m===member?{...m,accountId:account.id}:m)};save(room);
    }else if(member.accountId!==account.id)throw new AccessError(403,'다른 계정의 방 접속 정보입니다.');
    if(room.ai&&req.method==='POST')requireAdmin(account.role);
    if(req.method==='GET'&&!match[2]){const current=view(room,credential);reply(200,!scheduler.storageError(room.id)&&url.searchParams.get('revision')===String(room.revision)?{revision:room.revision}:{room:current});return;}
    if(req.method==='GET'&&match[2]==='record'){
     if(account.role!=='admin')throw new AccessError(403,'대국 기록 다운로드는 관리자만 사용할 수 있습니다.');
     roomView(room,credential);if(!room.game)throw new Error('게임을 먼저 시작하세요.');
     reply(200,room.record?aiMatchExport(room):{format:'gaia-human-room-record',schemaVersion:1,roomId:room.id,status:room.game.round.phase==='ended'?'completed':'playing',replay:replayFromHistory(room.recordInitialState??room.game,room.game),finalState:room.game});return;
    }
    if(req.method==='POST'&&match[2]==='ai-control'){requireAdmin(account.role);const next=controlAiRoom(room,credential,body.revision,body.operation);save(next);reply(200,{room:view(next,credential)});return;}
    if(req.method==='POST'&&['start','command'].includes(match[2])){
     const next=match[2]==='start'?pinAiProfile(startHumanPractice(room,credential,body.revision,randomBytes(16).toString('hex'),fixedHumanSetup)):applyRoomCommand(room,credential,body.revision,body.command);
     save(next);reply(200,{room:view(next,credential)});return;
    }
    reply(405,{error:'지원하지 않는 요청입니다.'});return;
   }
   if(req.method!=='GET'&&req.method!=='HEAD'){reply(405,{error:'지원하지 않는 요청입니다.'});return;}
   const pathname=decodeURIComponent(url.pathname),path=resolve(dist,`.${pathname}`);
   if(!path.startsWith(dist+sep)&&path!==dist){reply(404,{error:'없는 파일입니다.'});return;}
   const filePath=existsSync(path)&&statSync(path).isFile()?path:!extname(path)?resolve(dist,'index.html'):null;
   if(!filePath||!existsSync(filePath)){reply(404,{error:'먼저 npm run build를 실행하세요.'});return;}
   const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json'};
   res.writeHead(200,{'Content-Type':mime[extname(filePath)]??'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':extname(filePath)==='.html'?'no-cache':'public, max-age=3600'});res.end(req.method==='HEAD'?undefined:readFileSync(filePath));
  }catch(error){reply(error instanceof AccessError?error.status:400,{error:error instanceof Error?error.message:'요청을 처리하지 못했습니다.'});}
 });
 server.on('close',()=>scheduler.stop());
 for(const id of rooms.keys())scheduler.notify(id);
 return server;
}
