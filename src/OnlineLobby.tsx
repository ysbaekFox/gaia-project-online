import {useAccount} from './AccountGate.tsx';
import {accountRequest} from './account-api.ts';
import {playSound,soundEnabled,unlockSound,stopSound} from './ui/sound.ts';
import {useInterfaceSounds} from './ui/use-interface-sounds.ts';
import {useEffect,useRef,useState} from 'react';
import {App} from './App.tsx';
import type {RoomView,RoomCommand} from './multiplayer/room.ts';
import type {RulesMode,PlayerCount} from './map/state.ts';
type Session={id:string;token:string};
async function request(path:string,body?:unknown,token?:string){
 return accountRequest(`/api/rooms${path}`,body,token?{Authorization:`Bearer ${token}`}:{ });
}
function storedSession(id:string,accountId:string,legacy=false):Session|null {try{const token=localStorage.getItem(`gaia-room:${accountId}:${id}`)??(legacy?localStorage.getItem(`gaia-room:${id}`):null);return token?{id,token}:null;}catch{return null;}}
export function OnlineLobby(){
 const account=useAccount(),isAdmin=account.role==='admin';
 const savedSession=(id:string)=>storedSession(id,account.id,isAdmin);
 useInterfaceSounds();
 const [audioEnabled,setAudioEnabled]=useState(soundEnabled);
 const audioButton=<button data-sound="off" aria-pressed={audioEnabled} onClick={()=>{const enabled=!soundEnabled();try{localStorage.setItem('gaia:sound',enabled?'on':'off');}catch{}setAudioEnabled(enabled);if(enabled)unlockSound();else stopSound();}}>효과음 {audioEnabled?'켜짐':'꺼짐'}</button>;
 const previousGame=useRef<boolean|null>(null);
 const [tab,setTab]=useState<'create'|'join'>(()=>new URLSearchParams(location.search).has('room')?'join':'create');
 const [practice,setPractice]=useState<{seed:string;mode:RulesMode;count:PlayerCount}|null>(null);
 useEffect(()=>{if(!isAdmin)return;void accountRequest('/api/ai').then(data=>{if(data?.practice)setPractice(data.practice);}).catch(()=>{});},[]);
 const [solo,setSolo]=useState(false);
 const [factionBidding,setFactionBidding]=useState(true);
 const [aiMode,setAiMode]=useState<'none'|'opponents'|'self-play'>('none');
 const [code,setCode]=useState(()=>new URLSearchParams(location.search).get('room')??'');
 const [session,setSession]=useState<Session|null>(()=>{const id=new URLSearchParams(location.search).get('room');return id?savedSession(id):null;});
 const [room,setRoom]=useState<RoomView|null>(null);
 const [mode,setMode]=useState<RulesMode>('lost-fleet'),[count,setCount]=useState<PlayerCount>(4);
 useEffect(()=>{if(aiMode==='opponents'&&practice){setMode(practice.mode);setCount(practice.count);}},[aiMode,practice]);
 const [error,setError]=useState(''),[connected,setConnected]=useState(false),[busy,setBusy]=useState(false);
 const sending=useRef(false),latestRevision=useRef(-1);
 useEffect(()=>{if(room?.game&&previousGame.current===false)playSound('round');previousGame.current=room?!!room.game:null;},[room?.game]);

 function receive(next:RoomView){latestRevision.current=Math.max(latestRevision.current,next.revision);setRoom(prev=>!prev||prev.id!==next.id||next.revision>=prev.revision?next:prev);setConnected(true);}
 useEffect(()=>{
  if(!session)return;
  let cancelled=false,timer:ReturnType<typeof setTimeout>;
  async function poll(){
   try{const result=await request(`/${session!.id}?revision=${latestRevision.current}`,undefined,session!.token);if(!cancelled){if(result.room)receive(result.room);else setConnected(true);setError('');}}
   catch(e){if(!cancelled){setConnected(false);setError(e instanceof Error?e.message:'서버 연결이 끊겼습니다.');}}
   if(!cancelled)timer=setTimeout(poll,1000);
  }
  void poll();return()=>{cancelled=true;clearTimeout(timer);};
 },[session]);
 async function guarded(task:()=>Promise<void>){
  if(sending.current)throw new Error('앞선 요청을 처리 중입니다.');sending.current=true;setBusy(true);setError('');
  try{await task();}catch(e){setError(e instanceof Error?e.message:'요청 실패');throw e;}finally{sending.current=false;setBusy(false);}
 }
 function enter(result:{token:string;room:RoomView}){
  const next={id:result.room.id,token:result.token};
  try{localStorage.setItem(`gaia-room:${account.id}:${next.id}`,next.token);}catch{setError('접속 정보를 저장하지 못했습니다. 이 창을 닫으면 같은 자리로 재접속할 수 없습니다.');}
  playSound('confirm');latestRevision.current=result.room.revision;history.replaceState(null,'',`?room=${next.id}`);setCode(next.id);setRoom(result.room);setSession(next);setConnected(true);
 }
 function create(){void guarded(async()=>enter(await request('',{mode,count,solo,aiMode,factionBidding}))).catch(()=>{});}
 function join(){void guarded(async()=>{
  const id=code.trim().toLowerCase();if(!/^[a-f0-9]{8}$/.test(id))throw new Error('8자리 방 코드를 입력하세요.');
  const saved=savedSession(id);
  if(saved){try{const result=await request(`/${id}`,undefined,saved.token);enter({token:saved.token,room:result.room});return;}catch{ /* Reissue this account's room token. */ }}
  enter(await request(`/${id}/join`,{}));
 }).catch(()=>{});}
 async function send(command:RoomCommand){if(!room||!session||!connected)throw new Error('서버 연결을 확인하세요.');await guarded(async()=>receive((await request(`/${room.id}/command`,{revision:room.revision,command},session.token)).room));}
 function controlAi(operation:'pause'|'resume'){if(room&&session)void guarded(async()=>receive((await request(`/${room.id}/ai-control`,{revision:room.revision,operation},session.token)).room)).catch(()=>{});}
 function saveRecord(){if(isAdmin&&room&&session)void guarded(async()=>{
  const record=await request(`/${room.id}/record`,undefined,session.token);
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`gaia-room-${room.id}-record.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }).catch(()=>{});}
 function leave(){setAudioEnabled(soundEnabled());latestRevision.current=-1;setSession(null);setRoom(null);setConnected(false);setError('');history.replaceState(null,'',location.pathname);}
 if(room&&session)return <>
  <header className="online-bar"><strong>방 {room.id}</strong><span>{room.members.find(m=>m.playerId===room.you)?.nickname} · {room.you==='observer'?'관전':room.solo?'전체 플레이어 조작':room.you.replace('p','P')}</span><span role="status">{busy?'전송 중':connected?'연결됨':'재연결 중'}</span>{isAdmin&&room.game&&<button disabled={busy||!connected} onClick={saveRecord}>대국 기록 저장</button>}<button onClick={leave}>로비로</button></header>
  {error&&<p className="online-error" role="alert">{error}</p>}
  {room.ai&&<section className="ai-room-status" aria-label="AI 대국 상태"><span>{room.seats.find(s=>s.ai)?.ai?.search?.valueModelVersion?`학습 모델 · ${room.seats.find(s=>s.ai)!.ai!.search!.valueModelVersion!.slice(0,8)}`:'기본 전략 AI · 학습 모델 없음'}</span><strong role="status">{room.game?.round.phase==='ended'?'게임 종료':room.ai.failure?'AI 진행 오류':room.ai.paused?'일시정지':room.aiThinking?`${room.aiThinking.toUpperCase()} AI 생각 중`:room.game?'사용자 선택 대기':'대국 준비'}</strong>
   {isAdmin&&room.isHost&&room.game&&room.game.round.phase!=='ended'&&<button disabled={busy||!connected} onClick={()=>controlAi(room.ai!.paused?'resume':'pause')}>{room.ai.paused?'AI 진행 재개':'AI 진행 일시정지'}</button>}
   {room.ai.mode==='opponents'&&<span>{room.game?.round.phase==='ended'?'학습용 대국 기록 자동 저장 완료':'완료한 대국은 학습용으로 자동 저장됩니다.'}</span>}
   {room.aiFeedback&&<span>{room.aiFeedback.fallback?'검색 실패 · 기준선 AI로 진행':room.aiFeedback.retrieval==='used'?`경험 ${room.aiFeedback.used}개 후보 반영`:room.aiFeedback.retrieval==='disabled'?'경험 데이터셋 미연결':'일치하는 경험 없음'}</span>}
   {room.ai.failure&&<p role="alert">{room.ai.failure.message}</p>}
  </section>}
  {room.game?<div className="game-entrance" key={room.id}><App initialGame={room.game} online={{canExport:isAdmin,solo:room.solo,revision:room.revision,game:room.game,playerId:room.you,names:Object.fromEntries(room.seats.map(s=>[s.playerId,s.nickname])),busy:busy||!connected||!!room.ai?.paused,send}}/></div>:
   <main className="room-lobby">{audioButton}<h1>{room.ai?'AI 대국 준비':room.solo?'혼자 플레이 준비':'플레이어를 기다리는 중'}</h1><p>{room.mode==='base'?'본판':'잃어버린 함대'} · {room.count}인 · 종족 비딩 {room.factionBidding?'진행':'없음'}</p>{room.ai&&<p>{room.ai.mode==='self-play'?'AI끼리 대국하며 방장은 관전합니다.':`추첨된 내 좌석은 ${room.you.toUpperCase()}이며 나머지 좌석은 AI가 플레이합니다.`} 탐색 정책과 경험 데이터셋은 대국 동안 고정됩니다. AI 실력은 아직 평가 중입니다.</p>}{!room.solo&&!room.ai&&<><label>초대 링크<input readOnly value={`${location.origin}${location.pathname}?room=${room.id}`} onFocus={e=>e.target.select()}/></label><button onClick={()=>void navigator.clipboard.writeText(`${location.origin}${location.pathname}?room=${room.id}`).catch(()=>setError('초대 링크를 직접 복사해 주세요.'))}>초대 링크 복사</button></>}
    <ol>{room.seats.map(seat=><li key={seat.playerId}>{seat.nickname}{seat.playerId===room.you?' · 나':''}</li>)}</ol>
    {room.isHost?<button className="primary" disabled={busy||!connected||(!room.solo&&!room.ai&&room.members.length!==room.count)} onClick={()=>void guarded(async()=>receive((await request(`/${room.id}/start`,{revision:room.revision},session.token)).room)).catch(()=>{})}>게임 시작</button>:<p>모두 참가하면 방장이 게임을 시작합니다.</p>}
   </main>}
 </>;
 return <main className="room-lobby">{audioButton}<h1>Gaia Project Online</h1>{isAdmin&&<a href="/?testState=">테스트 상태 불러오기</a>}<p>방을 만들거나 초대받은 방에 참가하세요.</p>
  <div className="room-tabs" role="tablist" aria-label="방 접속 방식">{(['create','join'] as const).map(value=><button key={value} id={`room-tab-${value}`} role="tab" aria-selected={tab===value} aria-controls={`room-panel-${value}`} tabIndex={tab===value?0:-1} onClick={()=>{setTab(value);setError('');}} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?'create':e.key==='End'?'join':value==='create'?'join':'create';setTab(next);setError('');document.getElementById(`room-tab-${next}`)?.focus();}}}>{value==='create'?'방 만들기':'방 참가'}</button>)}</div>
  <section id="room-panel-create" role="tabpanel" aria-labelledby="room-tab-create" hidden={tab!=='create'}><div className="room-settings"><label>게임 모드<select disabled={aiMode==='opponents'&&!!practice} value={mode} onChange={e=>setMode(e.target.value as RulesMode)}><option value="base">본판</option><option value="lost-fleet">잃어버린 함대</option></select></label><label>인원<select disabled={aiMode==='opponents'&&!!practice} value={count} onChange={e=>setCount(Number(e.target.value) as PlayerCount)}>{[2,3,4].map(n=><option key={n} value={n}>{n}인</option>)}</select></label></div><label>참가 구성<select value={aiMode} onChange={e=>{setAiMode(e.target.value as typeof aiMode);setSolo(false);}}><option value="none">사람 플레이어</option>{isAdmin&&<><option value="opponents">나 + AI {count-1}명</option><option value="self-play">AI {count}명 자가 대국 · 관전</option></>}</select></label>{aiMode==='opponents'&&practice&&<p>학습 중인 셋업으로 플레이합니다.</p>}<label className="room-solo"><input type="checkbox" checked={factionBidding} onChange={e=>setFactionBidding(e.target.checked)}/>종족 비딩 진행</label><p>비딩을 끄면 배정된 종족으로 바로 시작 구조물을 배치합니다.</p><label className="room-solo"><input type="checkbox" checked={solo} onChange={e=>{setSolo(e.target.checked);setAiMode('none');}}/>혼자 플레이 · 방장이 모든 플레이어 조작</label><button disabled={busy} onClick={create}>방 만들기</button></section>
  <section id="room-panel-join" role="tabpanel" aria-labelledby="room-tab-join" hidden={tab!=='join'}><label>방 코드<input value={code} onChange={e=>setCode(e.target.value)} maxLength={8} autoCapitalize="none"/></label><button disabled={busy||!code.trim()} onClick={join}>참가 / 재접속</button></section>
  {session&&<button onClick={leave}>재접속 취소</button>}{error&&<p role="alert" className="error">{error}</p>}
 </main>;
}
