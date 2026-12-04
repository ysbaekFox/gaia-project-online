import {biddingScore} from './faction-auction.ts';
import {cloneGameState} from './clone-state.ts';
import { finalScoringTile } from './scoring-tiles.ts';
import type { GameState } from './setup.ts';
import type { Player,StructureType } from './factions.ts';
import { STRUCTURE_NAMES } from './factions.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import { distance } from '../map/layouts.ts';
import { getCells } from '../map/state.ts';
import type { Research } from './resources.ts';
import { TRACKS,TRACK_NAMES,FEDERATIONS,TECH_NAMES,FEDERATION_NAMES,ARTIFACT_NAMES,FREE_NAMES } from './main-state.ts';
import type { Cost,Pending } from './main-state.ts';
import { ensure,pay,grant,removeTokens,ownsTech,planetAt,colonyCounts,finalObjectiveValue,structurePower,offerPower,scoreEvent,queueCharge,expandFederations } from './effects.ts';
import { hasInstitute,advanceBuildTurn } from './power.ts';
import { navigationRange } from './terraforming.ts';
import { executeBuildMine,previewBuildMine } from './build-mine.ts';
import { startIncome } from './round.ts';
export type MainRequest=
 |{type:'RESEARCH';track:keyof Research}
 |{type:'UPGRADE';position:Axial;to:StructureType;academy?:'knowledge'|'qic'}
 |{type:'GAIA_PROJECT';position:Axial;tokens?:number[]}
 |{type:'PUBLIC_ACTION';id:string}
 |{type:'SPECIAL_ACTION';id:string;position?:Axial}
 |{type:'PASS';boosterId?:string}
 |{type:'EXPLORE';ship:string;tokens?:number[]}
 |{type:'ARTIFACT';id:string;tokens?:number[]}
 |{type:'FORM_FEDERATION';structureIds:string[];satellites:Axial[];tokens?:number[]}
 |{type:'FREE_ACTION';id:string;count?:number;powerExchange?:'nevlas'|'nevlas-ore-credit'}
 |{type:'CHOOSE_TECH';id:string;cover?:string}
 |{type:'CHOOSE_RESEARCH';track:keyof Research|null}
 |{type:'CHOOSE_MINE';position:Axial}
 |{type:'CHOOSE_GAIA';position:Axial;tokens?:number[]}
 |{type:'CHOOSE_RANGE';action:'mine'|'gaia'|'explore';position?:Axial;ship?:string;tokens?:number[]}
 |{type:'CHOOSE_FEDERATION';id:string}
 |{type:'CHOOSE_RESCORE';index:number}
 |{type:'CHOOSE_LOST_PLANET';position:Axial}
 |{type:'GAIA_RETURN';exchange?:string}
 |{type:'CHOOSE_TINKER';id:string}
 |{type:'CHOOSE_CHARGE';option:number}
 |{type:'END_TURN'};
export type MainAction=MainRequest&{useBrainstone?:boolean;playerId:string;turn:number;revision:number};
export interface MainPreview {legal:boolean;reason?:string;cost?:Cost;label?:string}
const requestBase=(s:GameState,id=s.main.pending[0]?.playerId??s.action.currentPlayerId)=>({playerId:id,turn:s.action.turn,revision:s.main.revision});
const enqueue=(s:GameState,p:Player,kind:Pending['kind'],extra:Partial<Pending>={})=>s.main.pending.push({playerId:p.id,kind,...extra});
const shipCell=(s:GameState,ship:string)=>getCells(s.map).find(c=>c.kind==='Interspace'&&c.sectorId===ship);
function rangeCost(s:GameState,p:Player,pos:Axial,bonus=0):number {
  const origins=[...s.structures.filter(x=>x.ownerId===p.id).map(x=>x.position),...s.spaceStations.filter(x=>x.ownerId===p.id).map(x=>x.position)];
  ensure(origins.length,'거리의 출발점이 없습니다.');
  return Math.max(0,Math.ceil((Math.min(...origins.map(c=>distance(c,pos)))-navigationRange(p.research.navigation)-(ownsTech(s,p.id,'lf-range')?1:0)-bonus)/2));
}
export function canAdvance(s:GameState,p:Player,track:keyof Research):boolean {
  return TRACKS.includes(track)&&p.research[track]<5&&!(track==='navigation'&&p.factionId==='bal-taks'&&!hasInstitute(s,p.id))&&(p.research[track]<4||(s.main.federationTokens[p.id].some(t=>t.green)&&!s.players.some(x=>x.research[track]===5)));
}
function advanceResearch(s:GameState,p:Player,track:keyof Research):void {
  ensure(canAdvance(s,p,track),'이 연구 트랙은 전진할 수 없습니다.');
  if(p.research[track]===4)s.main.federationTokens[p.id].find(t=>t.green)!.green=false;
  const level=++p.research[track];if(level===3)queueCharge(s,p,3);
  if(track==='terraforming') {if(level===1||level===4)grant(s,p,{ore:2});if(level===5)gainFederation(s,p,s.main.reservedFederation,'research');}
  if(track==='navigation') {if(level===1||level===3)grant(s,p,{qic:1});if(level===5)enqueue(s,p,'lost-planet');}
  if(track==='artificialIntelligence')grant(s,p,{qic:[0,1,1,2,2,4][level]});
  if(track==='gaiaProject'){if([1,3,4].includes(level))p.gaiaformers.available++;if(level===2)p.power.bowls[0]+=3;if(level===5)grant(s,p,{vp:4+colonyCounts(s,p.id).gaia});}
  if(track==='economy'&&level===5)grant(s,p,{ore:3,credits:6,power:6});
  if(track==='science'&&level===5)grant(s,p,{knowledge:9});
  scoreEvent(s,p,'research');
}
function federationEffect(s:GameState,p:Player,id:string):void {
  const v=FEDERATIONS[id];ensure(v,'없는 연방 토큰입니다.');grant(s,p,v);p.power.bowls[0]+=v.tokens??0;p.power.bowls[2]+=v.tokensIII??0;
  if(id==='gold-tech')enqueue(s,p,'technology');
  if(id==='gold-mine')enqueue(s,p,'mine',{bonus:{free:true,unlimited:true}});
  if(id==='gold-terraform')enqueue(s,p,'mine',{bonus:{free:true,steps:3}});
}
function gainFederation(s:GameState,p:Player,id:string,source:string):void {
  s.main.federationTokens[p.id].push({id,green:FEDERATIONS[id].green!==false,source});federationEffect(s,p,id);scoreEvent(s,p,'federation');
}
/** Cost only; upgrade() remains the authority for paths, supply and affordability. */
export function upgradeCost(s:GameState,ownerId:string,position:Axial,from:StructureType,to:StructureType):Cost {
 if(from==='mine')return {ore:2,credits:s.structures.some(t=>t.ownerId!==ownerId&&distance(t.position,position)<=2)?3:6};
 if(from==='tradingStation')return {ore:to==='researchLab'?3:4,credits:to==='researchLab'?5:6};
 return {ore:6,credits:6};
}
export function upgradeTargets(s:GameState,ownerId:string,from:StructureType):StructureType[]{
  const bescods=s.players.find(p=>p.id===ownerId)?.factionId==='bescods';
  const paths:Partial<Record<StructureType,StructureType[]>>={mine:['tradingStation'],tradingStation:bescods?['academy','researchLab']:['planetaryInstitute','researchLab'],researchLab:bescods?['planetaryInstitute']:['academy']};
  return paths[from]??[];
}
function upgrade(s:GameState,p:Player,a:Extract<MainRequest,{type:'UPGRADE'}>,free=false):Cost {
  const x=s.structures.find(x=>x.ownerId===p.id&&key(x.position)===key(a.position));ensure(x&&!x.shared&&!x.lost,'업그레이드 가능한 내 구조물이 아닙니다.');
  ensure(upgradeTargets(s,p.id,x.type).includes(a.to),'잘못된 업그레이드 경로입니다.');ensure(p.supply[a.to]>0,'구조물 공급이 부족합니다.');
  let cost=upgradeCost(s,p.id,x.position,x.type,a.to);
  if(free)cost={};pay(s,p,cost);
  if(a.to==='academy'){ensure(a.academy==='qic'||a.academy==='knowledge','학원 종류를 선택하세요.');ensure(!s.main.academy[p.id].includes(a.academy),'이미 건설한 학원입니다.');x.academy=a.academy;s.main.academy[p.id].push(a.academy);}
  p.supply[x.type]++;p.supply[a.to]--;x.type=a.to;
  if(a.to==='researchLab'||a.to==='academy')enqueue(s,p,'technology');
  if(a.to==='planetaryInstitute'){
    if(p.factionId==='gleens')gainFederation(s,p,'gleens','institute');
    if(p.factionId==='space-giants')enqueue(s,p,'technology');
  }
  scoreEvent(s,p,a.to==='tradingStation'?'trading':a.to==='researchLab'?'lab':'large');offerPower(s,p.id,x.position);return cost;
}
/** Structural quote only: it does not pay, authorize a turn, or assume funds. */
export function quoteGaiaProject(s:GameState,p:Player,pos:Axial,instant=false,range=0):Cost {
  ensure(getCells(s.map).some(c=>key(c)===key(pos))&&planetAt(s,pos)==='transdim','차원 변형 행성을 선택하세요.');
  ensure(!s.structures.some(x=>key(x.position)===key(pos))&&!s.gaiaformersOnBoard.some(x=>key(x.position)===key(pos)),'이미 점유한 칸입니다.');ensure(p.gaiaformers.available>0,'사용 가능한 가이아포머가 없습니다.');
  ensure(instant||p.research.gaiaProject>0,'가이아 연구가 필요합니다.');
  return {qic:rangeCost(s,p,pos,range),tokens:instant?0:[0,6,6,4,3,3][p.research.gaiaProject],gaiaformers:1};
}
function gaia(s:GameState,p:Player,pos:Axial,tokens?:number[],instant=false,range=0):Cost {
  const cost=quoteGaiaProject(s,p,pos,instant,range);pay(s,p,{qic:cost.qic});
  if(!instant)removeTokens(p,cost.tokens!,tokens,true);
  p.gaiaformers.available--;s.gaiaformersOnBoard.push({ownerId:p.id,position:{...pos}});
  if(instant)s.planetOverrides.push({position:{...pos},planet:'gaia'});return cost;
}
function explore(s:GameState,p:Player,ship:string,tokens?:number[],range=0):Cost {
  ensure(s.map.rulesMode==='lost-fleet','확장 행동입니다.');const c=shipCell(s,ship);ensure(c,'함선이 없습니다.');ensure(!s.main.explored[p.id].includes(ship),'이미 탐사한 함선입니다.');
  ensure(s.main.explored[p.id].length<(s.map.playerCount===2?2:3),'탐사 셔틀이 부족합니다.');
  const cost={vp:p.factionId==='bal-taks'?7:5,qic:rangeCost(s,p,c,range)};pay(s,p,cost);
  if(p.factionId==='taklons'){ensure(typeof p.power.brainstone==='number','탐사에 브레인스톤이 필요합니다.');p.power.brainstone='gaia';}
  if(['nevlas','itars'].includes(p.factionId))removeTokens(p,1,tokens);
  const occupied=s.main.shipSlots[ship].length;s.main.shipSlots[ship].push(p.id);s.main.explored[p.id].push(ship);queueCharge(s,p,[0,2,2,3][occupied]??0);
  // Cost preview must expose the token already removed above (Lost Fleet p.9).
  return {...cost,...(['nevlas','itars'].includes(p.factionId)?{tokens:1}:{})};
}
interface PublicSpace {id:string;name:string;cost:Cost;effect:string;ship?:string;baseOnly?:boolean}
export const PUBLIC_SPACES:PublicSpace[]=[
 {id:'power-knowledge3',name:'지식 3',cost:{power:7},effect:'knowledge3'},
 {id:'power-terraform2',name:'테라포밍 2 · 광산',cost:{power:5},effect:'terraform2'},
 {id:'power-ore',name:'광석 2',cost:{power:4},effect:'ore2'},
 {id:'power-credits',name:'크레딧 7',cost:{power:4},effect:'credits7'},
 {id:'power-knowledge2',name:'지식 2',cost:{power:4},effect:'knowledge2'},
 {id:'power-terraform1',name:'테라포밍 1 · 광산',cost:{power:3},effect:'terraform1'},
 {id:'power-tokens',name:'새 파워 토큰 2',cost:{power:3},effect:'tokens2'},
 {id:'qic-tech',name:'기술 획득',cost:{qic:4},effect:'tech',baseOnly:true},
 {id:'qic-rescore',name:'연방 보상 반복',cost:{qic:3},effect:'rescore',baseOnly:true},
 {id:'qic-types',name:'3승점 + 행성 종류',cost:{qic:2},effect:'types3',baseOnly:true},
 {id:'twilight-rescore',name:'Twilight · 연방 보상',ship:'twilight',cost:{qic:3},effect:'rescore'},
 {id:'twilight-upgrade',name:'Twilight · 연구소',ship:'twilight',cost:{power:3,ore:2},effect:'lab'},
 {id:'twilight-range',name:'Twilight · 거리 +3',ship:'twilight',cost:{knowledge:1},effect:'range'},
 {id:'eclipse-types',name:'Eclipse · 2승점 + 행성 종류',ship:'eclipse',cost:{qic:2},effect:'types2'},
 {id:'eclipse-research',name:'Eclipse · 연구',ship:'eclipse',cost:{power:3,knowledge:2},effect:'research'},
 {id:'eclipse-asteroid',name:'Eclipse · 소행성 광산',ship:'eclipse',cost:{credits:6},effect:'asteroid'},
 {id:'rebellion-tech',name:'Rebellion · 기술',ship:'rebellion',cost:{qic:3},effect:'tech'},
 {id:'rebellion-upgrade',name:'Rebellion · 교역소',ship:'rebellion',cost:{power:3,ore:1},effect:'trading'},
 {id:'rebellion-resources',name:'Rebellion · 자원',ship:'rebellion',cost:{knowledge:2},effect:'credits-qic'},
 {id:'tfmars-gaia',name:'T F Mars · 즉시 가이아',ship:'tfmars',cost:{power:2},effect:'gaia'},
 {id:'tfmars-terraform',name:'T F Mars · 테라포밍 1',ship:'tfmars',cost:{credits:3},effect:'terraform1'},
 {id:'tfmars-tech-vp',name:'T F Mars · 2승점 + 기본 기술',ship:'tfmars',cost:{qic:2},effect:'tech-vp'},
];
function applyEffect(s:GameState,p:Player,effect:string):void {
  const resources:Record<string,Cost>={knowledge3:{knowledge:3},knowledge2:{knowledge:2},ore2:{ore:2},credits7:{credits:7},'credits-qic':{credits:2,qic:1}};
  if(resources[effect])grant(s,p,resources[effect]);
  else if(effect==='tokens2')p.power.bowls[0]+=2;
  else if(effect.startsWith('terraform'))enqueue(s,p,'mine',{bonus:{steps:Number(effect.slice(-1))}});
  else if(effect==='tech')enqueue(s,p,'technology');
  else if(effect==='research')enqueue(s,p,'research');
  else if(effect==='rescore'){ensure(s.main.federationTokens[p.id].length,'반복할 연방 토큰이 없습니다.');enqueue(s,p,'rescore');}
  else if(effect==='types2'||effect==='types3')grant(s,p,{vp:Number(effect.slice(-1))+colonyCounts(s,p.id).types});
  else if(effect==='tech-vp')grant(s,p,{vp:2+s.main.technologies[p.id].filter(t=>!s.main.technologySlots.find(x=>x.id===t.id)?.advanced).length});
  else if(effect==='gaia')enqueue(s,p,'gaia');
  else if(effect==='range')enqueue(s,p,'range',{bonus:{range:3}});
  else if(effect==='asteroid')enqueue(s,p,'mine',{bonus:{asteroid:true,free:true}});
  else throw new Error('지원하지 않는 효과입니다.');
}
function techEffect(s:GameState,p:Player,id:string):void {
  const c=colonyCounts(s,p.id);
  const v:Record<string,Cost>={'ore-qic':{ore:1,qic:1},'types-knowledge':{knowledge:c.types},vp7:{vp:7},'lf-resources':{ore:1,knowledge:3},'mines-vp':{vp:c.mines*2},'trading-vp':{vp:c.trading*4},'gaia-vp-instant':{vp:c.gaia*2},'sectors-vp':{vp:c.sectors*2},'sectors-ore':{ore:c.sectors},'federations-vp':{vp:c.federations*5},'large-vp':{vp:c.large*6},'deep-vp':{vp:c.deep*4}};
  if(v[id])grant(s,p,v[id]);if(id==='lf-mine')enqueue(s,p,'mine',{bonus:{steps:2,free:true}});
}
function chooseTech(s:GameState,p:Player,id:string,cover?:string):void {
  const slot=s.main.technologySlots.find(t=>t.id===id&&t.remaining>0&&(!t.ship||s.main.explored[p.id].includes(t.ship)));
  ensure(slot,'선택할 수 없는 기술입니다.');ensure(!s.main.technologies[p.id].some(t=>t.id===id),'이미 보유한 기술입니다.');
  if(slot.advanced){ensure(slot.track?p.research[slot.track]>=4:s.map.playerCount===2?p.resources.vp>=25:s.main.explored[p.id].length>=3,'고급 기술 조건이 부족합니다.');
    const green=s.main.federationTokens[p.id].find(t=>t.green),basic=s.main.technologies[p.id].find(t=>t.id===cover&&!t.covered&&!s.main.technologySlots.find(x=>x.id===t.id)?.advanced);
    ensure(green&&basic,'녹색 연방 토큰과 덮을 기본 기술이 필요합니다.');green.green=false;basic.covered=true;
  }
  slot.remaining--;s.main.technologies[p.id].push({id,covered:false,...(slot.advanced&&cover?{covers:cover}:{})});techEffect(s,p,id);
  const track=slot.advanced?undefined:slot.track;
  // A standard tile under a track already determines the research destination.
  // Use the normal advancement path so rewards and any power/planet choices remain intact.
  if(track){if(canAdvance(s,p,track))advanceResearch(s,p,track);}
  else if(TRACKS.some(t=>canAdvance(s,p,t)))enqueue(s,p,'research',{optional:true});
}
function artifact(s:GameState,p:Player,id:string,tokens?:number[]):void {
  ensure(s.map.rulesMode==='lost-fleet'&&s.main.explored[p.id].includes('twilight'),'Twilight 탐사가 필요합니다.');ensure(s.main.artifacts.includes(id),'남은 유물이 아닙니다.');removeTokens(p,6,tokens);
  s.main.artifacts=s.main.artifacts.filter(x=>x!==id);s.main.ownedArtifacts[p.id].push(id);const c=colonyCounts(s,p.id);
  if(id==='proto'||id==='asteroid'){
    const isNew=!s.main.virtualMines[p.id].includes(id)&&!s.structures.some(x=>x.ownerId===p.id&&!x.shared&&planetAt(s,x.position)===id);
    s.main.virtualMines[p.id].push(id);grant(s,p,{vp:7});scoreEvent(s,p,'mine');if(isNew){scoreEvent(s,p,'new-type');if(p.factionId==='geodens'&&hasInstitute(s,p.id))grant(s,p,{knowledge:3});}
  }
  const v:Record<string,Cost>={'gaia-track':{vp:p.research.gaiaProject*3},'science-track':{vp:p.research.science*3},tracks:{vp:TRACKS.filter(t=>p.research[t]>=3).length*3},'knowledge-qic':{knowledge:3,qic:1},'ore-credits-a':{ore:2,credits:5},'ore-credits-b':{ore:3,credits:3},types:{vp:3+c.types},deep:{vp:3*c.deep}};
  if(v[id])grant(s,p,v[id]);if(id==='rescore')applyEffect(s,p,'rescore');
}
export function passPoints(s:GameState,p:Player):number {
  const c=colonyCounts(s,p.id),id=s.round.selectedBoosters[p.id];
  const values:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-01':3*(p.gaiaformers.available+s.gaiaformersOnBoard.filter(x=>x.ownerId===p.id).length+s.main.gaiaFormers[p.id]),'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
  let points=values[id]??0;
  for(const [id,value] of Object.entries({'pass-labs':c.labs*3,'pass-federations':c.federations*3,'pass-types':c.types,'pass-asteroid':c.asteroid*2,'pass-deep':c.deep*3}))if(ownsTech(s,p.id,id))points+=value;
  return points;
}
function passScore(s:GameState,p:Player):void {p.resources.vp+=passPoints(s,p);}
/** Pure final bonuses, shared by actual scoring and AI projections. Does not add pass rewards. */
export function finalScoreBonuses(s:GameState):Record<string,number> {
  const scores=finalObjectiveBonuses(s);
    for(const p of s.players)scores[p.id]+=TRACKS.reduce((v,t)=>v+Math.max(0,p.research[t]-2)*4,0)+Math.floor((p.resources.credits+p.resources.ore+p.resources.knowledge)/3);
  for(const p of s.players)scores[p.id]-=biddingScore(s,p.id);
  return scores;
}
/** Objective-only component, shared with stage-aware AI estimates. */
export function finalObjectiveBonuses(s:GameState):Record<string,number> {
  const scores:Record<string,number>=Object.fromEntries(s.players.map(p=>[p.id,0]));
    // Final objective ranking, including the printed neutral competitor in a two-player game.
    for(const objective of s.main.finalScoring){const values=s.players.map(p=>({id:p.id,value:finalObjectiveValue(s,p.id,objective)}));
      if(s.players.length===2)values.push({id:'neutral',value:finalScoringTile(objective,s.map.rulesMode).neutral});
      values.sort((a,b)=>b.value-a.value);let rank=0;while(rank<values.length){const group=values.filter(x=>x.value===values[rank].value);const points=Math.floor(group.reduce((n,_,i)=>n+([18,12,6,0][rank+i]??0),0)/group.length);for(const x of group){const p=s.players.find(p=>p.id===x.id);if(p&&!(objective==='distance'&&x.value===0)){scores[p.id]+=points;}}rank+=group.length;}
    }  return scores;
}
function finishRound(s:GameState):void {
  if(s.round.number===6){s.round.phase='ended';
    const scores=finalScoreBonuses(s);for(const p of s.players){p.resources.vp+=scores[p.id];s.main.finalScores[p.id]=scores[p.id];}return;
  }
  // Variable turn order (base rulebook, PDF p.19): every pass position matters.
  s.playerOrder=[...s.main.passed];
  s.firstPlayerId=s.playerOrder[0];s.main.passed=[];s.main.used=[];
  for(const p of s.players){const selected=s.main.tinkerSelected[p.id];if(selected)s.main.tinkerTiles[p.id]=s.main.tinkerTiles[p.id].filter(x=>x!==selected);}s.main.tinkerSelected={};
  s.round.number++;s.round.revision++;s.round.incomeApplied=false;s.round.gaiaComplete=false;s.round.incomeRecords=[];s.round.pendingIncome=[];
  const first=s.playerOrder.indexOf(s.firstPlayerId);s.round.boosterOrder=[...s.playerOrder.slice(first),...s.playerOrder.slice(0,first)].reverse();
  s.action.currentPlayerId=s.firstPlayerId;s.action.turn++;startIncome(s);
}
// Explicit bundles preserve legacy recorded single exchanges and never carry power between actions.
const NEVLAS_POWER_EXCHANGES:Record<string,{cost:Cost;reward:Cost;label:string}>={
 'power-credit':{cost:{power:2},reward:{credits:2},label:'III 토큰 1 → 크레딧 2'},
 'power-ore':{cost:{power:6},reward:{ore:2},label:'III 토큰 3 → 광석 2'},
 'power-qic':{cost:{power:4},reward:{qic:1},label:'III 토큰 2 → QIC 1'},
 'power-knowledge':{cost:{power:4},reward:{knowledge:1},label:'III 토큰 2 → 지식 1'},
 'ore-credit':{cost:{power:4},reward:{ore:1,credits:1},label:'III 토큰 2 → 광석 1 · 크레딧 1'},
};
function nevlasExchange(id:string,mode:'nevlas'|'nevlas-ore-credit'){
 ensure(mode==='nevlas'||mode==='nevlas-ore-credit','파워 교환 방식이 올바르지 않습니다.');
 ensure(mode!=='nevlas-ore-credit'||id==='power-ore','광석·크레딧 파워 교환 요청이 올바르지 않습니다.');
 const exchange=NEVLAS_POWER_EXCHANGES[mode==='nevlas-ore-credit'?'ore-credit':id];
 ensure(exchange&&id.startsWith('power-'),'파워 교환 요청이 올바르지 않습니다.');return exchange;
}
function freeAction(s:GameState,p:Player,id:string,useBrainstone?:boolean,powerExchange?:'nevlas'|'nevlas-ore-credit'):Cost {
 if(powerExchange!==undefined){
  ensure(p.factionId==='nevlas'&&hasInstitute(s,p.id),'네블라 의회가 필요합니다.');
  const exchange=nevlasExchange(id,powerExchange);pay(s,p,exchange.cost,useBrainstone);grant(s,p,exchange.reward);return exchange.cost;
 }
 const conversions:Record<string,{cost:Cost;reward:Cost}>={'power-qic':{cost:{power:4},reward:{qic:1}},'power-ore':{cost:{power:3},reward:{ore:1}},'power-knowledge':{cost:{power:4},reward:{knowledge:1}},'power-credit':{cost:{power:1},reward:{credits:1}},'qic-ore':{cost:{qic:1},reward:{ore:1}},'ore-credit':{cost:{ore:1},reward:{credits:1}},'knowledge-credit':{cost:{knowledge:1},reward:{credits:1}},'ore-token':{cost:{ore:1},reward:{}}};
 if(conversions[id]){const v=conversions[id];pay(s,p,v.cost,useBrainstone);grant(s,p,v.reward);if(id==='ore-token')p.power.bowls[0]++;return v.cost;}
 if(id==='burn'){ensure(p.power.bowls[1]>=2,'II 구역 토큰 2개가 필요합니다.');p.power.bowls[1]-=2;p.power.bowls[2]++;if(p.factionId==='itars')p.gaiaPower++;return {};}
 if(id==='burn-brainstone'){ensure(p.power.brainstone===1&&p.power.bowls[1]>0,'II 구역 브레인스톤과 토큰이 필요합니다.');p.power.bowls[1]--;p.power.brainstone=2;return {};}
 if(id==='burn-discard-brainstone'){ensure(p.power.brainstone===1&&p.power.bowls[1]>0,'II 구역 브레인스톤과 토큰이 필요합니다.');p.power.brainstone=null;p.power.bowls[1]--;p.power.bowls[2]++;return {};}
 if(id==='xenos-token'){ensure(p.factionId==='xenos'&&s.map.rulesMode==='lost-fleet','확장 제노스 행동입니다.');pay(s,p,{ore:1});p.power.bowls[2]++;return {ore:1};}
 if(id==='bal-taks'){ensure(p.factionId==='bal-taks'&&p.gaiaformers.available>0,'사용할 가이아포머가 없습니다.');p.gaiaformers.available--;s.main.gaiaFormers[p.id]++;grant(s,p,{qic:1});return {};}
 if(id==='nevlas'){ensure(p.factionId==='nevlas'&&p.power.bowls[2]>0,'III 구역 토큰이 필요합니다.');p.power.bowls[2]--;p.gaiaPower++;grant(s,p,{knowledge:1});return {};}
 if(id.startsWith('hadsch-')){ensure(p.factionId==='hadsch-hallas'&&hasInstitute(s,p.id),'의회 능력이 필요합니다.');const k=id.slice(7);ensure(['ore','knowledge','qic'].includes(k),'없는 교환입니다.');const cost={credits:k==='ore'?3:4};pay(s,p,cost);grant(s,p,{[k]:1});return cost;}
 throw new Error('없는 자유 행동입니다.');
}
export const FREE_ACTIONS=['power-qic','power-ore','power-knowledge','power-credit','qic-ore','ore-credit','knowledge-credit','ore-token','burn','burn-brainstone','burn-discard-brainstone','xenos-token','bal-taks','nevlas','hadsch-ore','hadsch-knowledge','hadsch-qic'];
function freeRequests(s:GameState,p:Player):Extract<MainRequest,{type:'FREE_ACTION'}>[]{
 const doubled=p.factionId==='nevlas'&&hasInstitute(s,p.id);
 const requests:Extract<MainRequest,{type:'FREE_ACTION'}>[]=FREE_ACTIONS.map(id=>({type:'FREE_ACTION',id,...(doubled&&id.startsWith('power-')?{powerExchange:'nevlas' as const}:{})}));
 if(doubled)requests.push({type:'FREE_ACTION',id:'power-ore',powerExchange:'nevlas-ore-credit'});
 return requests;
}
function special(s:GameState,p:Player,id:string,position?:Axial):void {
 const used=`${p.id}:${id}`;ensure(!s.main.used.includes(used)||id==='firaks','이번 라운드에 이미 사용했습니다.');
 if(id==='booster-terraform'){ensure(s.round.selectedBoosters[p.id]==='base-04','테라포밍 부스터가 없습니다.');applyEffect(s,p,'terraform1');}
 else if(id==='booster-range'){ensure(s.round.selectedBoosters[p.id]==='base-05','항법 부스터가 없습니다.');applyEffect(s,p,'range');}
 else if(id==='booster-gaia'){ensure(s.round.selectedBoosters[p.id]==='lost-fleet-04','가이아 부스터가 없습니다.');applyEffect(s,p,'gaia');}
 else if(['charge4','action-ore','action-knowledge','action-qic-credits'].includes(id)){ensure(ownsTech(s,p.id,id),'특별 행동 기술이 없습니다.');grant(s,p,id==='charge4'?{power:4}:id==='action-ore'?{ore:3}:id==='action-knowledge'?{knowledge:3}:{qic:1,credits:5});}
 else if(id==='academy-qic'){ensure(s.main.academy[p.id].includes('qic'),'QIC 학원이 없습니다.');grant(s,p,{qic:1});}
 else if(id==='bescods'){ensure(p.factionId==='bescods','종족 행동이 아닙니다.');enqueue(s,p,'research',{lowest:true});}
 else if(id==='space-giants'){ensure(s.map.rulesMode==='lost-fleet'&&p.factionId==='space-giants','종족 행동이 아닙니다.');applyEffect(s,p,'terraform2');}
 else if(id==='gleens'){ensure(s.map.rulesMode==='lost-fleet'&&p.factionId==='gleens','종족 행동이 아닙니다.');enqueue(s,p,'range',{bonus:{range:2}});}
 else if(id==='tinkeroids'){ensure(p.factionId==='tinkeroids'&&hasInstitute(s,p.id)&&s.main.tinkerSelected[p.id],'선택한 전용 행동이 없습니다.');const tile=s.main.tinkerSelected[p.id];if(tile.startsWith('terraform'))applyEffect(s,p,tile==='terraform'?'terraform1':tile);else grant(s,p,tile==='charge'?{power:4}:tile==='knowledge3'?{knowledge:3}:{qic:tile==='qic3'?3:1});}
 else {
  ensure(p.factionId===id&&hasInstitute(s,p.id),'사용 가능한 의회 행동이 아닙니다.');ensure(position,'대상 칸이 필요합니다.');
  const own=s.structures.find(x=>x.ownerId===p.id&&key(x.position)===key(position));
  if(id==='ambas'){ensure(own?.type==='mine'&&!own.lost,'내 광산을 선택하세요.');const pi=s.structures.find(x=>x.ownerId===p.id&&x.type==='planetaryInstitute')!;[own.position,pi.position]=[pi.position,own.position];for(const f of s.main.federations.filter(f=>f.ownerId===p.id))f.structures=f.structures.map(id=>id===own.id?pi.id:id===pi.id?own.id:id);}
  else if(id==='firaks'){ensure(own?.type==='researchLab'&&p.supply.tradingStation>0,'연구소와 교역소 공급이 필요합니다.');own.type='tradingStation';p.supply.researchLab++;p.supply.tradingStation--;scoreEvent(s,p,'trading');enqueue(s,p,'research');offerPower(s,p.id,position);}
  else if(id==='moweyds'){ensure(own&&!s.powerRings.some(r=>r.ownerId===p.id&&key(r.position)===key(position)),'링이 없는 내 구조물을 선택하세요.');s.powerRings.push({ownerId:p.id,position:{...position}});}
  else if(id==='ivits'){ensure(getCells(s.map).some(c=>key(c)===key(position))&&!planetAt(s,position)&&!shipCell(s,getCells(s.map).find(c=>key(c)===key(position))!.sectorId)&&!s.spaceStations.some(x=>key(x.position)===key(position)),'빈 우주를 선택하세요.');ensure(s.spaceStations.filter(x=>x.ownerId===p.id).length<6,'우주 정거장 공급이 부족합니다.');pay(s,p,{qic:rangeCost(s,p,position)});s.spaceStations.push({ownerId:p.id,position:{...position}});}
  else throw new Error('없는 종족 행동입니다.');
 }
 if(id!=='firaks')s.main.used.push(used);
}
const CHOICES:Partial<Record<MainRequest['type'],Pending['kind']>>={CHOOSE_TECH:'technology',CHOOSE_RESEARCH:'research',CHOOSE_MINE:'mine',CHOOSE_GAIA:'gaia',CHOOSE_RANGE:'range',CHOOSE_FEDERATION:'federation-token',CHOOSE_RESCORE:'rescore',CHOOSE_LOST_PLANET:'lost-planet',GAIA_RETURN:'gaia-return',CHOOSE_TINKER:'tinker',CHOOSE_CHARGE:'charge'};
/** Validation and execution are the same transaction, evaluated on an isolated clone. */
function transact(state:GameState,a:MainAction,checkContinuation=true):{state:GameState;cost:Cost} {
 if('position' in a&&a.position)ensure(Number.isInteger(a.position.q)&&Number.isInteger(a.position.r),'좌표는 정수여야 합니다.');
 const s=cloneGameState(state);const pending=s.main.pending[0];
 ensure(s.placement.status==='complete'&&(s.round.phase==='action'||s.round.phase==='gaia'),'행동 가능한 단계가 아닙니다.');
 ensure(a.turn===s.action.turn&&a.revision===s.main.revision,'오래된 행동 요청입니다.');
 ensure(a.playerId===(pending?.playerId??s.action.currentPlayerId),'현재 선택권자가 아닙니다.');
 ensure(!pending||CHOICES[a.type]===pending.kind,'남은 선택을 먼저 처리하세요.');
 ensure(pending||(!CHOICES[a.type]&&!s.action.pendingPower.length&&!s.main.passed.includes(a.playerId)),'지금 할 수 없는 행동입니다.');
 ensure(!s.main.postAction||a.type==='FREE_ACTION'||a.type==='END_TURN','주 행동은 이미 완료했습니다.');
 const p=s.players.find(p=>p.id===a.playerId)!;let cost:Cost={};
 const remaining=pending?s.main.pending.splice(1):[];
 if(pending)s.main.pending.shift();
 switch(a.type){
  case 'END_TURN':ensure(s.main.postAction,'종료할 주 행동이 없습니다.');s.main.holdTurn=false;s.main.postAction=false;break;
  case 'CHOOSE_CHARGE':ensure(Number.isInteger(a.option)&&pending!.powerOptions?.[a.option],'유효하지 않은 충전 선택입니다.');p.power=structuredClone(pending!.powerOptions[a.option]);break;
  case 'RESEARCH':cost={knowledge:4};pay(s,p,cost);advanceResearch(s,p,a.track);break;
  case 'UPGRADE':cost=upgrade(s,p,a);break;
  case 'GAIA_PROJECT':cost=gaia(s,p,a.position,a.tokens);break;
  case 'EXPLORE':cost=explore(s,p,a.ship,a.tokens);break;
  case 'ARTIFACT':artifact(s,p,a.id,a.tokens);cost={tokens:6};break;
  case 'FREE_ACTION':{
   const count=a.count===undefined?1:a.count;
   ensure(Number.isInteger(count)&&count>=1&&count<=100,'교환 수량은 1~100의 정수여야 합니다.');
   for(let i=0;i<count;i++){
    const paid=freeAction(s,p,a.id,a.useBrainstone,a.powerExchange);
    for(const k of Object.keys(paid) as (keyof Cost)[])cost[k]=(cost[k]??0)+(paid[k]??0);
   }
   break;
  }
  case 'SPECIAL_ACTION':special(s,p,a.id,a.position);break;
  case 'PUBLIC_ACTION':{
   const space=PUBLIC_SPACES.find(x=>x.id===a.id);ensure(space&&!s.main.used.includes(a.id),'행동 공간이 없거나 이미 사용했습니다.');
   ensure(!space.baseOnly||s.map.rulesMode==='base','확장에서는 함선 QIC 행동을 사용하세요.');ensure(!space.ship||(s.map.rulesMode==='lost-fleet'&&s.main.explored[p.id].includes(space.ship)&&!!shipCell(s,space.ship)),'해당 함선 탐사가 필요합니다.');
   cost=space.cost;pay(s,p,cost,a.useBrainstone);s.main.used.push(a.id);
   if(space.effect==='trading'||space.effect==='lab')enqueue(s,p,'mine',{bonus:{},track:space.effect==='trading'?'economy':'science'});else applyEffect(s,p,space.effect);
   if(space.ship&&space.cost.qic)scoreEvent(s,p,'ship');break;
  }
  case 'FORM_FEDERATION':cost=p.factionId==='ivits'?{qic:a.satellites.length}:{tokens:a.satellites.length};formFederation(s,p,a.structureIds,a.satellites,a.tokens);enqueue(s,p,'federation-token');break;
  case 'PASS':{
   if(s.round.number<6)ensure(a.boosterId&&s.round.availableBoosters.includes(a.boosterId),'남은 부스터를 선택하세요.');else ensure(!a.boosterId,'마지막 라운드에는 부스터를 받지 않습니다.');
   s.main.holdTurn=false;s.main.postAction=false;passScore(s,p);const old=s.round.selectedBoosters[p.id];if(a.boosterId){s.round.availableBoosters=s.round.availableBoosters.filter(x=>x!==a.boosterId);s.round.selectedBoosters[p.id]=a.boosterId;}else delete s.round.selectedBoosters[p.id];if(old)s.round.availableBoosters.push(old);s.main.passed.push(p.id);
   if(s.main.passed.length===s.players.length)finishRound(s);break;
  }
  case 'CHOOSE_TECH':chooseTech(s,p,a.id,a.cover);break;
  case 'CHOOSE_RESEARCH':
   if(a.track===null)ensure(pending!.optional||!TRACKS.some(t=>(!pending!.track||pending!.track===t)&&canAdvance(s,p,t)),'가능한 연구를 선택하세요.');
   else {ensure(!pending!.track||pending!.track===a.track,'지정 연구 트랙을 선택하세요.');if(pending!.lowest)ensure(p.research[a.track]===Math.min(...TRACKS.map(t=>p.research[t])),'가장 낮은 연구를 선택하세요.');advanceResearch(s,p,a.track);}break;
  case 'CHOOSE_MINE':{
   if(pending!.track){const to=pending!.track==='economy'?'tradingStation':'researchLab';cost=upgrade(s,p,{type:'UPGRADE',position:a.position,to},true);break;}
   const bonus={...pending!.bonus,gaiaPhase:s.round.phase==='gaia'};if(bonus.asteroid)ensure(planetAt(s,a.position)==='asteroid','소행성을 선택하세요.');
   const before=s.action.turn,offers=s.action.pendingPower;s.action.pendingPower=[];const quote=previewBuildMine(s,{type:'BUILD_MINE',playerId:p.id,turn:before,position:a.position},bonus);if(quote.legal)cost=quote.cost.total;const copy=executeBuildMine(s,{type:'BUILD_MINE',playerId:p.id,turn:before,position:a.position},bonus);copy.main.postAction=false;copy.action.turn=before;copy.action.currentPlayerId=p.id;
   Object.assign(s,copy);s.action.pendingPower.unshift(...offers);break;
  }
  case 'CHOOSE_GAIA':cost=gaia(s,p,a.position,a.tokens,true);break;
  case 'CHOOSE_RANGE':
   if(a.action==='gaia'){ensure(a.position,'칸을 선택하세요.');cost=gaia(s,p,a.position,a.tokens,false,pending!.bonus?.range);}
   else if(a.action==='explore'){ensure(a.ship,'함선을 선택하세요.');cost=explore(s,p,a.ship,a.tokens,pending!.bonus?.range);}
   else {ensure(a.position,'칸을 선택하세요.');const turn=s.action.turn,offers=s.action.pendingPower;s.action.pendingPower=[];const quote=previewBuildMine(s,{type:'BUILD_MINE',playerId:p.id,turn,position:a.position},pending!.bonus);if(quote.legal)cost=quote.cost.total;const next=executeBuildMine(s,{type:'BUILD_MINE',playerId:p.id,turn,position:a.position},pending!.bonus);next.main.postAction=false;Object.assign(s,next);s.action.pendingPower.unshift(...offers);s.action.turn=turn;s.action.currentPlayerId=p.id;}break;
  case 'CHOOSE_FEDERATION':{
   ensure((s.main.federationSupply[a.id]??0)>0,'연방 토큰 공급이 없습니다.');const parts=a.id.split(':');ensure(parts.length===1||s.main.explored[p.id].includes(parts[0]),'해당 함선을 탐사해야 합니다.');s.main.federationSupply[a.id]--;gainFederation(s,p,parts.at(-1)!,'federation');break;
  }
  case 'CHOOSE_RESCORE':ensure(Number.isInteger(a.index)&&s.main.federationTokens[p.id][a.index],'보유 연방 토큰을 선택하세요.');federationEffect(s,p,s.main.federationTokens[p.id][a.index].id);break;
  case 'CHOOSE_LOST_PLANET':{
   ensure(getCells(s.map).some(c=>key(c)===key(a.position))&&!planetAt(s,a.position)&&!s.structures.some(x=>key(x.position)===key(a.position))&&!s.spaceStations.some(x=>key(x.position)===key(a.position))&&!s.main.federations.some(f=>f.satellites.some(c=>key(c)===key(a.position)))&&!['twilight','eclipse','tfmars','rebellion'].some(ship=>key(shipCell(s,ship)??{q:999,r:999})===key(a.position)),'잃어버린 행성을 놓을 빈 우주가 아닙니다.');cost={qic:rangeCost(s,p,a.position)};pay(s,p,cost);const before=colonyCounts(s,p.id);s.planetOverrides.push({position:{...a.position},planet:'lost'});s.structures.push({id:`lost-${p.id}`,ownerId:p.id,type:'mine',position:{...a.position},lost:true});const after=colonyCounts(s,p.id);scoreEvent(s,p,'mine');if(after.types>before.types){scoreEvent(s,p,'new-type');if(p.factionId==='geodens'&&hasInstitute(s,p.id))grant(s,p,{knowledge:3});}if(after.sectors>before.sectors){scoreEvent(s,p,'new-sector');if(p.factionId==='darkanians'&&hasInstitute(s,p.id))grant(s,p,{knowledge:1,credits:2});}expandFederations(s,p.id);offerPower(s,p.id,a.position);break;
  }
  case 'GAIA_RETURN':{
   if(a.exchange==='technology'){ensure(p.factionId==='itars'&&hasInstitute(s,p.id)&&p.gaiaPower>=4,'아이타 기술 비용이 부족합니다.');p.gaiaPower-=4;s.main.pending.unshift({playerId:p.id,kind:'technology'},{playerId:p.id,kind:'gaia-return'});}
   else if(a.exchange){ensure(p.factionId==='terrans'&&hasInstitute(s,p.id),'테란 의회 능력이 필요합니다.');const n=a.exchange==='credits'?1:a.exchange==='ore'?3:4;ensure(['credits','ore','knowledge','qic'].includes(a.exchange)&&p.gaiaPower>=n,'교환할 가이아 파워가 부족합니다.');p.gaiaPower-=n;p.power.bowls[1]+=n;grant(s,p,{[a.exchange]:1});s.main.pending.unshift({playerId:p.id,kind:'gaia-return'});}
   else {p.power.bowls[p.factionId==='terrans'?1:0]+=p.gaiaPower;p.gaiaPower=0;if(p.power.brainstone==='gaia')p.power.brainstone=0;p.gaiaformers.available+=s.main.gaiaFormers[p.id];s.main.gaiaFormers[p.id]=0;}break;
  }
  case 'CHOOSE_TINKER':ensure(p.factionId==='tinkeroids'&&s.main.tinkerTiles[p.id].includes(a.id)&&(s.round.number<4?['charge','terraform','qic']:['terraform3','qic3','knowledge3']).includes(a.id),'사용할 수 없는 전용 타일입니다.');s.main.tinkerSelected[p.id]=a.id;break;
  default:throw new Error('알 수 없는 행동입니다.');
 }
 if(checkContinuation&&s.main.pending.length&&['RESEARCH','PUBLIC_ACTION','SPECIAL_ACTION','UPGRADE','FORM_FEDERATION','CHOOSE_TECH','CHOOSE_FEDERATION','CHOOSE_RESCORE','ARTIFACT','GAIA_RETURN'].includes(a.type)){
  ensure(mainActionProposals(s,s.main.pending[0].playerId).some(choice=>{try{transact(s,choice,false);return true;}catch{return false;}}),'효과를 처리할 합법적인 대상이 없습니다.');
 }
 s.main.pending.push(...remaining);
 s.main.revision++;
 if(s.round.phase==='gaia'&&!s.main.pending.length&&!s.action.pendingPower.length){s.round.phase='action';s.round.gaiaComplete=true;s.action.currentPlayerId=s.firstPlayerId;}
 else if(s.round.phase==='action'&&a.type!=='FREE_ACTION'&&!s.main.pending.length&&!s.action.pendingPower.length)advanceBuildTurn(s);
 return {state:s,cost};
}
import { formFederation } from './federation.ts';
export function previewMainAction(s:GameState,a:MainAction):MainPreview {try {const result=transact(s,a);return {legal:true,cost:{...result.cost},label:actionLabel(a)};}catch(e){return {legal:false,reason:e instanceof Error?e.message:String(e)};}}
export function executeMainAction(s:GameState,a:MainAction):GameState {return transact(s,a).state;}
/** Unvalidated proposals for bounded AI menus. Callers must use the same engine
 * preview before executing; this is not a legal-action API. */
export function mainActionProposals(s:GameState,id:string):MainAction[] {
 const base=requestBase(s,id),p=s.players.find(p=>p.id===id);if(!p)return [];
 const out:MainRequest[]=[],pending=s.main.pending[0],cells=getCells(s.map);
 if(pending){
  switch(pending.kind){
   case 'charge':out.push(...(pending.powerOptions??[]).map((_,option)=>({type:'CHOOSE_CHARGE' as const,option})));break;
   case 'technology':for(const t of s.main.technologySlots)if(t.advanced){for(const c of s.main.technologies[id])out.push({type:'CHOOSE_TECH',id:t.id,cover:c.id});}else out.push({type:'CHOOSE_TECH',id:t.id});break;
   case 'research':out.push(...TRACKS.map(track=>({type:'CHOOSE_RESEARCH' as const,track})),{type:'CHOOSE_RESEARCH',track:null});break;
   case 'mine':out.push(...cells.map(position=>({type:'CHOOSE_MINE' as const,position})));break;
   case 'gaia':out.push(...cells.filter(c=>planetAt(s,c)==='transdim').map(position=>({type:'CHOOSE_GAIA' as const,position})));break;
   case 'range':for(const position of cells){out.push({type:'CHOOSE_RANGE',action:'mine',position},{type:'CHOOSE_RANGE',action:'gaia',position});}out.push(...['twilight','eclipse','rebellion','tfmars'].map(ship=>({type:'CHOOSE_RANGE' as const,action:'explore' as const,ship})));break;
   case 'federation-token':out.push(...Object.keys(s.main.federationSupply).map(id=>({type:'CHOOSE_FEDERATION' as const,id})));break;
   case 'rescore':out.push(...s.main.federationTokens[id].map((_,index)=>({type:'CHOOSE_RESCORE' as const,index})));break;
   case 'lost-planet':out.push(...cells.map(position=>({type:'CHOOSE_LOST_PLANET' as const,position})));break;
   case 'gaia-return':out.push({type:'GAIA_RETURN'},...['technology','ore','credits','knowledge','qic'].map(exchange=>({type:'GAIA_RETURN' as const,exchange})));break;
   case 'tinker':out.push(...s.main.tinkerTiles[id].map(id=>({type:'CHOOSE_TINKER' as const,id})));break;
  }
 }else{
  if(s.main.postAction)return [...freeRequests(s,p).flatMap(a=>p.power.brainstone===2&&a.id.startsWith('power-')?[{...base,...a,useBrainstone:false},{...base,...a,useBrainstone:true}]:[{...base,...a}]),{...base,type:'END_TURN'}];
  out.push(...TRACKS.map(track=>({type:'RESEARCH' as const,track})));
  for(const x of s.structures.filter(x=>x.ownerId===id))for(const to of ['tradingStation','researchLab','planetaryInstitute','academy'] as const){if(to==='academy')for(const academy of ['knowledge','qic'] as const)out.push({type:'UPGRADE',position:x.position,to,academy});else out.push({type:'UPGRADE',position:x.position,to});}
  for(const position of cells.filter(c=>planetAt(s,c)==='transdim'))out.push({type:'GAIA_PROJECT',position});
  out.push(...PUBLIC_SPACES.map(x=>({type:'PUBLIC_ACTION' as const,id:x.id})),...freeRequests(s,p));
  if(s.round.number<6)out.push(...s.round.availableBoosters.map(boosterId=>({type:'PASS' as const,boosterId})));else out.push({type:'PASS'});
  out.push(...['twilight','eclipse','rebellion','tfmars'].map(ship=>({type:'EXPLORE' as const,ship})),...s.main.artifacts.map(id=>({type:'ARTIFACT' as const,id})));
  for(const id of ['booster-terraform','booster-range','booster-gaia','charge4','action-ore','action-knowledge','action-qic-credits','academy-qic','bescods','gleens','space-giants','tinkeroids'])out.push({type:'SPECIAL_ACTION',id});
  if(['ambas','firaks','moweyds','ivits'].includes(p.factionId))for(const position of cells)out.push({type:'SPECIAL_ACTION',id:p.factionId,position});
  // Zero-satellite connected federations are offered directly; arbitrary routes use the board editor.
  const own=s.structures.filter(x=>x.ownerId===id),left=[...own];while(left.length){const group=[left.pop()!];for(const x of group)for(let i=left.length-1;i>=0;i--)if(distance(x.position,left[i].position)<=1)group.push(left.splice(i,1)[0]);out.push({type:'FORM_FEDERATION',structureIds:group.map(x=>x.id),satellites:[]});}
 }
 return out.flatMap(a=>p.power.brainstone===2&&((a.type==='PUBLIC_ACTION'&&PUBLIC_SPACES.find(x=>x.id===a.id)?.cost.power)||(a.type==='FREE_ACTION'&&a.id.startsWith('power-')))?[{...base,...a,useBrainstone:false},{...base,...a,useBrainstone:true}]:[{...base,...a}]);
}
export function getLegalMainActions(s:GameState,id=s.main.pending[0]?.playerId??s.action.currentPlayerId):MainAction[] {
 if(!['action','gaia'].includes(s.round.phase)||s.placement.status!=='complete')return [];
 if(s.action.pendingPower.length&&!s.main.pending.length)return [];
 return mainActionProposals(s,id).filter(a=>previewMainAction(s,a).legal).map(a=>structuredClone(a));
}
export function actionLabel(a:MainRequest):string {
 switch(a.type){
 case 'END_TURN':return '턴 종료';case 'CHOOSE_CHARGE':return `파워 충전 선택 ${a.option+1}`;
 case 'RESEARCH':return `${TRACK_NAMES[a.track]} 연구`;
 case 'UPGRADE':return `${STRUCTURE_NAMES[a.to]} 업그레이드${a.academy?` · ${a.academy==='qic'?'QIC':'지식'}`:''}`;
 case 'GAIA_PROJECT':return '가이아 프로젝트';case 'PUBLIC_ACTION':return PUBLIC_SPACES.find(x=>x.id===a.id)?.name??a.id;
 case 'SPECIAL_ACTION':return `특별 행동 · ${TECH_NAMES[a.id]??({'booster-terraform':'부스터 테라포밍','booster-range':'부스터 항법','booster-gaia':'즉시 가이아',bescods:'최저 연구',ambas:'의회 교환',firaks:'연구소 다운그레이드',ivits:'우주 정거장',moweyds:'파워 링',gleens:'거리 +2','space-giants':'테라포밍 2',tinkeroids:'전용 타일','academy-qic':'QIC 학원'}[a.id]??a.id)}`;
 case 'PASS':return a.boosterId?`패스 · ${a.boosterId}`:'패스';case 'EXPLORE':return `${a.ship} 탐사`;case 'ARTIFACT':return `유물 · ${ARTIFACT_NAMES[a.id]??a.id}`;
 case 'FORM_FEDERATION':return '연방 결성';case 'FREE_ACTION':{
   const label=a.powerExchange?nevlasExchange(a.id,a.powerExchange).label:FREE_NAMES[a.id]??a.id,count=a.count??1;
   if(count===1)return label;
   if(a.id==='nevlas')return `토큰 III ${count}개 가이아 이동 → 지식 ${count}`;
   if(a.id==='bal-taks')return `포머 ${count}개 가이아 이동 → QIC ${count}`;
   return a.id.startsWith('burn')?`${label} × ${count}`:label.replace(/\d+/g,n=>String(Number(n)*count));
  }
 case 'CHOOSE_TECH':return `${TECH_NAMES[a.id]??a.id}${a.cover?` (덮기: ${TECH_NAMES[a.cover]??a.cover})`:''}`;
 case 'CHOOSE_RESEARCH':return a.track?`${TRACK_NAMES[a.track]} 진보`:'연구 종료';case 'CHOOSE_MINE':return '대상 확정';case 'CHOOSE_GAIA':return '즉시 가이아 변환';
 case 'CHOOSE_RANGE':return a.action==='mine'?'거리 보너스 광산':a.action==='gaia'?'거리 보너스 가이아':`${a.ship} 탐사`;
 case 'CHOOSE_FEDERATION':return `연방 토큰 · ${FEDERATION_NAMES[a.id.split(':').at(-1)!]??a.id}`;case 'CHOOSE_RESCORE':return `연방 토큰 ${a.index+1} 보상 반복`;
 case 'CHOOSE_LOST_PLANET':return '잃어버린 행성 배치';case 'GAIA_RETURN':return a.exchange?`가이아 파워 → ${{ore:'광석',credits:'크레딧',knowledge:'지식',qic:'QIC',technology:'기술'}[a.exchange]??a.exchange}`:'남은 파워 반환';case 'CHOOSE_TINKER':return `이번 라운드 · ${{charge:'파워 4충전',terraform:'테라포밍 1단계 광산',qic:'QIC 1',terraform3:'테라포밍 3단계 광산',qic3:'QIC 3',knowledge3:'지식 3'}[a.id]??a.id}`;
 }
}
