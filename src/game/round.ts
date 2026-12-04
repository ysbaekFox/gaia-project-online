import {cloneGameState} from './clone-state.ts';
import { ownsTech } from './effects.ts';
import { key } from '../map/hex.ts';
import type { GameState } from './setup.ts';
import type { Player } from './factions.ts';
import type { Resources,Power } from './resources.ts';
import { booster,drawBoosters } from './boosters.ts';
import type { Income } from './boosters.ts';
import { freeChargeOptions } from './power.ts';
import type { RulesMode } from '../map/state.ts';
export interface IncomeSource {id:string;name:string;income:Income}
export interface IncomeRecord {playerId:string;sources:IncomeSource[];before:{resources:Resources;power:Power};after:{resources:Resources;power:Power}}
export interface IncomeIcon {id:string;playerId:string;source:string;kind:'charge'|'tokens';amount:number}
export interface RoundState {
  number:number;phase:'faction-auction'|'initial-placement'|'booster-selection'|'income'|'action'|'gaia'|'ended';revision:number;
  boosterOrder:string[];availableBoosters:string[];selectedBoosters:Record<string,string>;
  incomeRecords:IncomeRecord[];pendingIncome:IncomeIcon[];incomeApplied:boolean;gaiaComplete:boolean;
}
export function createRound(mode:RulesMode,order:readonly string[],first:string,seed:string|number):RoundState {
  const i=order.indexOf(first),clockwise=[...order.slice(i),...order.slice(0,i)];
  return {number:1,phase:'initial-placement',revision:0,boosterOrder:clockwise.reverse(),availableBoosters:drawBoosters(mode,order.length,seed),selectedBoosters:{},incomeRecords:[],pendingIncome:[],incomeApplied:false,gaiaComplete:false};
}
export function roundPlayer(state:GameState):string {
  if(state.factionAuction&&state.factionAuction.status!=='complete')return state.factionAuction.currentPlayerId;
  if(state.main.pending.length)return state.main.pending[0].playerId;
  if(state.round.phase==='booster-selection')return state.round.boosterOrder.find(id=>!state.round.selectedBoosters[id])??state.firstPlayerId;
  if(state.round.phase==='income')return state.round.pendingIncome[0]?.playerId??state.firstPlayerId;
  return state.action.currentPlayerId;
}
/** Current-round sources. The exported name is retained for existing setup/UI consumers. */
export function firstRoundIncome(state:GameState,p:Player):IncomeSource[] {
  const sources:IncomeSource[]=[{id:'board',name:'보드 기본 수입',income:{ore:p.factionId==='ambas'?2:1,knowledge:1,...(p.factionId==='hadsch-hallas'?{credits:3}:{}),...((p.factionId==='itars'||(p.factionId==='lantids'&&state.map.rulesMode==='lost-fleet'))?{tokens:1}:{})}}];
  const mines=state.structures.filter(s=>s.ownerId===p.id&&s.type==='mine'&&!s.lost).length;
  const ore=[1,1,0,1,1,1,1,1].slice(0,mines).reduce((a,b)=>a+b,0);
  if(mines)sources.push({id:'mines',name:`광산 ${mines}개`,income:{ore}});
  if(state.structures.some(s=>s.ownerId===p.id&&s.type==='planetaryInstitute')) {
    const income:Income={charge:p.factionId==='space-giants'?6:4};
    if(p.factionId==='gleens')income.ore=1;
    else if(p.factionId==='xenos')income.qic=1;
    else income.tokens=['ambas','bescods'].includes(p.factionId)?2:1;
    if(p.factionId==='ivits')income.qic=1;
    sources.push({id:'institute',name:'의회 수입',income});
  }
  const count=(type:string)=>state.structures.filter(x=>x.ownerId===p.id&&x.type===type).length;
  const ts=count('tradingStation'),labs=count('researchLab');
  if(ts)sources.push({id:'trading',name:'교역소',income:p.factionId==='bescods'?{knowledge:ts}:{credits:[3,4,4,5].slice(0,ts).reduce((a,b)=>a+b,0)}});
  if(p.factionId==='nevlas'){
    // Each uncovered lab is a separate charge icon; players may interleave token income.
    for(let i=0;i<labs;i++)sources.push({id:`lab-${i+1}`,name:`연구소 ${i+1}`,income:{charge:2}});
  }else if(labs)sources.push({id:'labs',name:'연구소',income:p.factionId==='bescods'?{credits:[3,4,4].slice(0,labs).reduce((a,b)=>a+b,0)}:{knowledge:labs}});
  if(state.main.academy[p.id].includes('knowledge'))sources.push({id:'academy',name:'학원',income:{knowledge:2}});
  const econ=p.research.economy;
  if(econ>0&&econ<5){let income:Income=[{}, {credits:2,charge:1},{ore:1,credits:2,charge:2},{ore:1,credits:3,charge:3},{ore:2,credits:4,charge:4}][econ];
    if(state.map.rulesMode==='lost-fleet'&&econ>=3)income=state.main.economySide==='A'?{ore:econ-2,credits:2,charge:econ===3?3:2}:{ore:econ-2,credits:econ===3?3:4,vp:1};
    sources.push({id:'economy',name:`경제 연구 ${econ}`,income});}
  if(p.research.science>0&&p.research.science<5)sources.push({id:'science',name:'과학 연구',income:{knowledge:p.research.science}});
  for(const [id,income] of Object.entries({'income-ore-power':{ore:1,charge:1},'income-credits':{credits:4},'income-credits-knowledge':{credits:1,knowledge:1}}))if(ownsTech(state,p.id,id))sources.push({id,name:'기술 수입',income});
  if(state.main.ownedArtifacts[p.id].includes('income-knowledge-ore'))sources.push({id:'artifact-resource',name:'유물 수입',income:{ore:1,knowledge:1}});
  if(state.main.ownedArtifacts[p.id].includes('income-tokens'))sources.push({id:'artifact-tokens',name:'유물 토큰 III',income:{tokensIII:2}});
  const id=state.round.selectedBoosters[p.id];
  if(id)sources.push({id:'booster',name:`부스터 · ${booster(id).name}`,income:booster(id).income});
  return sources;
}
function snapshot(p:Player){return structuredClone({resources:p.resources,power:p.power});}
export function startIncome(state:GameState):void {
  if(state.round.incomeApplied)throw new Error('이번 라운드 수입이 이미 적용되었습니다.');
  state.round.phase='income';state.round.incomeApplied=true;
  // Resource incomes are capped once per source. Power icons remain indivisible choices.
  for(const id of [...state.round.boosterOrder].reverse()) {
    const p=state.players.find(p=>p.id===id)!,before=snapshot(p),sources=firstRoundIncome(state,p);
    for(const source of sources) {
      const v=source.income;
      p.resources.ore=Math.min(15,p.resources.ore+(v.ore??0)+(p.factionId==='gleens'&&!state.main.academy[p.id].includes('qic')?(v.qic??0):0));
      p.resources.credits=Math.min(30,p.resources.credits+(v.credits??0));
      p.resources.knowledge=Math.min(15,p.resources.knowledge+(v.knowledge??0));
      if(p.factionId!=='gleens'||state.main.academy[p.id].includes('qic'))p.resources.qic+=v.qic??0;
      p.resources.vp+=v.vp??0;p.power.bowls[2]+=v.tokensIII??0;
      for(const kind of ['charge','tokens'] as const)if(v[kind])state.round.pendingIncome.push({id:`${p.id}:${source.id}:${kind}`,playerId:p.id,source:source.name,kind,amount:v[kind]!});
    }
    state.round.incomeRecords.push({playerId:p.id,sources,before,after:snapshot(p)});
  }
}
export type RoundAction=
  |{type:'SELECT_BOOSTER';playerId:string;revision:number;boosterId:string}
  |{type:'RESOLVE_INCOME';playerId:string;revision:number;iconId:string;option:number}
  |{type:'FINISH_INCOME';playerId:string;revision:number};
export function incomeOptions(state:GameState,icon:IncomeIcon):Power[] {
  const power=state.players.find(p=>p.id===icon.playerId)!.power;
  if(icon.kind==='charge')return freeChargeOptions(power,icon.amount);
  const next=structuredClone(power);next.bowls[0]+=icon.amount;return [next];
}
export function previewRoundAction(state:GameState,action:RoundAction):{legal:true}|{legal:false;reason:string} {
  const no=(reason:string)=>({legal:false as const,reason});
  if(!action||state.placement.status!=='complete')return no('시작 구조물을 먼저 배치하세요.');
  if(action.revision!==state.round.revision||action.playerId!==roundPlayer(state))return no('현재 선택 차례가 아니거나 오래된 요청입니다.');
  if(action.type==='SELECT_BOOSTER') {
    if(state.round.phase!=='booster-selection'||state.round.selectedBoosters[action.playerId])return no('부스터 선택 단계가 아닙니다.');
    if(!state.round.availableBoosters.includes(action.boosterId))return no('남은 후보에 없는 부스터입니다.');
  } else if(action.type==='RESOLVE_INCOME') {
    const icon=state.round.pendingIncome.find(i=>i.id===action.iconId&&i.playerId===action.playerId);
    if(state.round.phase!=='income'||!icon||!Number.isInteger(action.option)||!incomeOptions(state,icon)[action.option])return no('유효하지 않은 수입 선택입니다.');
  } else if(action.type==='FINISH_INCOME') {
    if(state.round.phase!=='income'||!state.round.incomeApplied||state.round.pendingIncome.length)return no('남은 수입을 먼저 처리하세요.');

  } else return no('알 수 없는 라운드 행동입니다.');
  return {legal:true};
}
export function getLegalRoundActions(state:GameState,playerId=roundPlayer(state)):RoundAction[] {
  const base={playerId,revision:state.round.revision};let actions:RoundAction[]=[];
  if(state.round.phase==='booster-selection')actions=state.round.availableBoosters.map(boosterId=>({type:'SELECT_BOOSTER',...base,boosterId}));
  if(state.round.phase==='income')actions=state.round.pendingIncome.length
    ?state.round.pendingIncome.filter(i=>i.playerId===playerId).flatMap(i=>incomeOptions(state,i).map((_,option)=>({type:'RESOLVE_INCOME' as const,...base,iconId:i.id,option})))
    :[{type:'FINISH_INCOME',...base}];
  return actions.filter(a=>previewRoundAction(state,a).legal);
}
export function executeRoundAction(state:GameState,action:RoundAction):GameState {
  const result=previewRoundAction(state,action);if(!result.legal)throw new Error(result.reason);
  const next=cloneGameState(state);next.round.revision++;
  if(action.type==='SELECT_BOOSTER') {
    next.round.selectedBoosters[action.playerId]=action.boosterId;
    next.round.availableBoosters=next.round.availableBoosters.filter(id=>id!==action.boosterId);
    if(Object.keys(next.round.selectedBoosters).length===next.players.length)startIncome(next);
  } else if(action.type==='RESOLVE_INCOME') {
    const icon=state.round.pendingIncome.find(i=>i.id===action.iconId)!;
    const player=next.players.find(p=>p.id===action.playerId)!;
    player.power=structuredClone(incomeOptions(state,icon)[action.option]);
    next.round.pendingIncome=next.round.pendingIncome.filter(i=>i.id!==action.iconId);
    next.round.incomeRecords.find(r=>r.playerId===player.id)!.after=snapshot(player);
  } else {
    // Base p.10: income precedes conversion; Gaiaformers stay until a mine replaces them.
    for(const former of next.gaiaformersOnBoard)if(!next.planetOverrides.some(x=>key(x.position)===key(former.position)))next.planetOverrides.push({position:{...former.position},planet:'gaia'});
    for(const id of [...next.round.boosterOrder].reverse()){
      const p=next.players.find(p=>p.id===id)!;
      if(p.gaiaPower||p.power.brainstone==='gaia'||next.main.gaiaFormers[id])next.main.pending.push({playerId:id,kind:'gaia-return'});
      if(p.factionId==='tinkeroids')next.main.pending.push({playerId:id,kind:'tinker'});
    }
    next.round.gaiaComplete=!next.main.pending.length;next.round.phase=next.main.pending.length?'gaia':'action';
    next.action={currentPlayerId:next.firstPlayerId,turn:next.action.turn,pendingPower:[]};
  }
  return next;
}
