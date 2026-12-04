import {TEST_STATES} from './test-states.ts';
import {useEffect,useRef,useState} from 'react';
import {App} from './App.tsx';
import {loadGameSnapshotDetailed} from './game/load-snapshot.ts';
import type {GameState} from './game/setup.ts';
import {useInterfaceSounds} from './ui/use-interface-sounds.ts';
type Entry={id:string;name:string;description:string;file:string};
export function TestStateLab(){
 useInterfaceSounds();
 const [entries,setEntries]=useState<Entry[]>(TEST_STATES),[game,setGame]=useState<GameState|null>(null),[revision,setRevision]=useState(0),[error,setError]=useState(''),[name,setName]=useState(''),[warnings,setWarnings]=useState<string[]>([]);
 const request=useRef(0);
 function apply(text:string,label:string){const parsed=loadGameSnapshotDetailed(text);setGame(parsed.gameState);setWarnings(parsed.warnings);setName(label);setRevision(n=>n+1);setError('');window.scrollTo({top:0,behavior:'instant'});}
 async function open(entry:Entry){const id=++request.current;try{const response=await fetch(entry.file);if(!response.ok)throw new Error('상태 파일을 읽지 못했습니다.');const text=await response.text();if(id!==request.current)return;apply(text,entry.name);history.replaceState(null,'',`?testState=${encodeURIComponent(entry.id)}`);}catch(e){if(id===request.current)setError(String(e));}}
 useEffect(()=>{setEntries(TEST_STATES);const id=new URLSearchParams(location.search).get('testState');if(id){const entry=TEST_STATES.find(e=>e.id===id)??TEST_STATES[0];void open(entry);}return()=>{request.current++;};},[]);

 return <><section className="test-state-lab" aria-label="테스트 상태 불러오기"><h1>Game State 테스트</h1><p>이 화면은 온라인 방과 분리된 로컬 테스트입니다. 다른 파일을 열면 현재 테스트 진행을 교체합니다.</p><div className="test-state-controls"><select aria-label="테스트 시나리오" value="" onChange={e=>{const entry=entries.find(x=>x.id===e.target.value);if(entry)void open(entry);}}><option value="">시나리오 선택 ({entries.length})</option>{entries.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select><label>JSON 불러오기 <input type="file" accept=".json,application/json" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;const id=++request.current;try{const text=await file.text();if(id===request.current){apply(text,file.name);history.replaceState(null,'','?testState=');}}catch(err){if(id===request.current)setError(String(err));}}}/></label><a href="/">방 목록으로</a></div>{name&&<p><strong>{name}</strong></p>}{warnings.map(w=><p key={w} role="status">{w}</p>)}{error&&<p role="alert">{error}</p>}<details open={!game}><summary>시나리오 목록 · JSON 다운로드</summary><ul>{entries.map(e=><li key={e.id}><a href={`?testState=${e.id}`}>{e.name}</a> · <a href={e.file} download>JSON</a><p>{e.description}</p></li>)}</ul></details></section>{game&&<App key={revision} initialGame={game}/>}</>;
}
