import {useMemo,useState} from 'react';
import type {GameState} from './game/setup.ts';
import type {RoundAction} from './game/round.ts';
import type {Power} from './game/resources.ts';
import {incomeOptions,roundPlayer} from './game/round.ts';
import {previewIncomePlan} from './ui/income-plan.ts';
import type {IncomeSelection} from './ui/income-plan.ts';
const powerText=(power:Power)=>`I·II·III: ${power.bowls.join(' · ')}${power.brainstone!==null?` / 브레인스톤 ${power.brainstone==='gaia'?'가이아':power.brainstone+1}`:''}`;
export function IncomePlanner({game,onConfirm}:{game:GameState;onConfirm:(actions:Extract<RoundAction,{type:'RESOLVE_INCOME'}>[])=>void}){
 const [selections,setSelections]=useState<IncomeSelection[]>([]),[notice,setNotice]=useState('');
 const plan=useMemo(()=>previewIncomePlan(game,selections),[game,selections]);
 const owner=roundPlayer(game),icons=game.round.pendingIncome.filter(i=>i.playerId===owner);
 function toggle(iconId:string,power:Power){
  const existing=plan.selections.findIndex(s=>s.iconId===iconId);
  const requested=existing<0?[...plan.selections,{iconId,power}]:plan.selections.filter(s=>s.iconId!==iconId);
  const next=previewIncomePlan(game,requested);
  setSelections(next.selections);setNotice(next.selections.length<requested.length?'순서가 바뀌어 이후 브레인스톤 충전 결과를 다시 선택해야 합니다.':'');
 }
 const choices=icons.flatMap(icon=>{
  const index=plan.selections.findIndex(s=>s.iconId===icon.id),selected=index>=0;
  const optionState=selected?previewIncomePlan(game,plan.selections.slice(0,index)).state:plan.state;
  return incomeOptions(optionState,icon).map((power,option)=>({
   icon,power,option,index,selected,
   chosen:selected&&JSON.stringify(power)===JSON.stringify(plan.selections[index].power),
  }));
 }).sort((a,b)=>(a.chosen?a.index:icons.length)-(b.chosen?b.index:icons.length));
 return <div className="income-planner">
  <p className="income-instruction">처리할 순서대로 선택하세요. 선택한 항목은 순서대로 앞에 모입니다. 다시 누르면 해제됩니다.</p>
  <div className="income-choices">{choices.map(({icon,power,option,index,selected,chosen})=>{
    return <button key={`${icon.id}:${option}`} className="income-choice" aria-pressed={chosen} data-income-icon={icon.id} data-income-option={option} data-income-order={chosen?index+1:undefined} disabled={selected&&!chosen} onClick={()=>toggle(icon.id,power)}>
    {chosen&&<span className="income-order" aria-label={`선택 순서 ${index+1}`}>{index+1}</span>}
    <span>{icon.id.includes(':booster:')?'부스터':icon.source} · {icon.kind==='tokens'?`새 토큰 ${icon.amount}개(I)`:`파워 ${icon.amount}충전`}</span>
    <small>결과 · {powerText(power)}</small>
   </button>;
  })}</div>
  <p className="income-preview">확정 후 {powerText(plan.state.players.find(p=>p.id===owner)!.power)}</p>
  {notice&&<p className="hint">{notice}</p>}
  <div className="income-plan-actions"><button disabled={!selections.length} onClick={()=>{setSelections([]);setNotice('');}}>선택 초기화</button><button className="primary" disabled={!plan.complete} onClick={()=>onConfirm(plan.actions)}>수입 순서 확인</button></div>
 </div>;
}
