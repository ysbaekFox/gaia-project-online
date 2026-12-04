import type {GameState} from './setup.ts';
import {getCells,validateMap} from '../map/state.ts';
import {key} from '../map/hex.ts';
import {FACTIONS,STRUCTURE_NAMES,validateAssignments} from './factions.ts';
import {TRACKS,TECH_NAMES,FEDERATIONS,ARTIFACTS,SHIPS} from './main-state.ts';
import {BOOSTERS} from './boosters.ts';
import {PLANET_WHEEL} from './terraforming.ts';
import {PLANET_NAMES} from '../map/catalog.ts';
import {roundScoringPool,finalScoringPool} from './scoring-tiles.ts';

// Validate unknown JSON before any engine function reads it. Extra fields are
// preserved (coordinates in older saves can contain printed cell metadata).
type Check=(value:unknown,path:string)=>void;
function requireState(ok:unknown,path:string,reason:string):asserts ok {
 if(!ok)throw new Error(`게임 상태 오류 · ${path}: ${reason}`);
}
const object:Check=(v,p)=>requireState(v!==null&&typeof v==='object'&&!Array.isArray(v),p,'객체가 필요합니다.');
const str:Check=(v,p)=>requireState(typeof v==='string'&&v.length>0,p,'문자열이 필요합니다.');
const bool:Check=(v,p)=>requireState(typeof v==='boolean',p,'참/거짓 값이 필요합니다.');
const integer=(min=0,max=Number.MAX_SAFE_INTEGER):Check=>(v,p)=>requireState(typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max,p,`${min}~${max} 범위의 정수가 필요합니다.`);
const nat=integer(),signed=integer(-Number.MAX_SAFE_INTEGER);
const one=(values:readonly unknown[]):Check=>(v,p)=>requireState(values.includes(v),p,'허용되지 않는 값입니다.');
const optional=(check:Check):Check=>(v,p)=>{if(v!==undefined)check(v,p);};
const array=(check:Check):Check=>(v,p)=>{requireState(Array.isArray(v),p,'배열이 필요합니다.');v.forEach((x,i)=>check(x,`${p}[${i}]`));};
const shape=(fields:Record<string,Check>):Check=>(v,p)=>{object(v,p);for(const [k,c] of Object.entries(fields))c((v as Record<string,unknown>)[k],`${p}.${k}`);};
const record=(check:Check):Check=>(v,p)=>{object(v,p);for(const [k,x] of Object.entries(v as object))check(x,`${p}.${k}`);};
const pos=shape({q:signed,r:signed}),track=one(TRACKS),structure=one(Object.keys(STRUCTURE_NAMES));
const resources=shape({ore:integer(0,15),credits:integer(0,30),knowledge:integer(0,15),qic:nat,vp:signed});
const power=shape({bowls:(v,p)=>{array(nat)(v,p);requireState((v as unknown[]).length===3,p,'파워 구역은 3개입니다.');},brainstone:one([null,0,1,2,'gaia'])});
const piece=shape({ownerId:str,position:pos});
const pending=shape({playerId:str,kind:one(['technology','research','mine','gaia','range','federation-token','rescore','lost-planet','gaia-return','tinker','charge']),powerOptions:optional(array(power)),optional:optional(bool),lowest:optional(bool),track:optional(track),bonus:optional(shape({gaiaPhase:optional(bool),steps:optional(nat),range:optional(nat),free:optional(bool),asteroid:optional(bool),unlimited:optional(bool)}))});
const tech=one(Object.keys(TECH_NAMES)),artifact=one(ARTIFACTS),federation=one(Object.keys(FEDERATIONS));
const academy=one(['knowledge','qic']),tinker=one(['charge','terraform','qic','terraform3','qic3','knowledge3']);
const requestFields:Record<string,Record<string,Check>>={
 'place-initial-structure':{ownerId:str,stepIndex:nat,structureType:structure,position:pos},
 FACTION_BID:{amount:nat},FACTION_PASS:{},CHOOSE_FACTION:{factionId:one(FACTIONS.map(f=>f.id))},
 SELECT_BOOSTER:{boosterId:str},RESOLVE_INCOME:{iconId:str,option:nat},FINISH_INCOME:{},
 BUILD_MINE:{position:pos},RESOLVE_POWER:{accept:bool,option:optional(nat)},RESEARCH:{track},
 UPGRADE:{position:pos,to:structure,academy:optional(academy)},GAIA_PROJECT:{position:pos},PUBLIC_ACTION:{id:str},SPECIAL_ACTION:{id:str,position:optional(pos)},PASS:{boosterId:optional(str)},EXPLORE:{ship:one(SHIPS)},ARTIFACT:{id:artifact},FORM_FEDERATION:{structureIds:array(str),satellites:array(pos)},FREE_ACTION:{id:str,count:optional(integer(1)),powerExchange:optional(one(['nevlas','nevlas-ore-credit']))},
 CHOOSE_TECH:{id:tech,cover:optional(tech)},CHOOSE_RESEARCH:{track:one([...TRACKS,null])},CHOOSE_MINE:{position:pos},CHOOSE_GAIA:{position:pos},CHOOSE_RANGE:{action:one(['mine','gaia','explore']),position:optional(pos),ship:optional(one(SHIPS))},CHOOSE_FEDERATION:{id:str},CHOOSE_RESCORE:{index:nat},CHOOSE_LOST_PLANET:{position:pos},GAIA_RETURN:{exchange:optional(str)},CHOOSE_TINKER:{id:tinker},CHOOSE_CHARGE:{option:nat},END_TURN:{},
};
export const validateRecordedRequest:Check=(v,path)=>{
 object(v,path);const a=v as Record<string,unknown>;str(a.type,`${path}.type`);
 requireState(Object.hasOwn(requestFields,a.type as string),`${path}.type`,'알 수 없는 행동입니다.');
 const type=a.type as string;
 const timing:Record<string,Check>=type==='place-initial-structure'?{}:['FACTION_BID','FACTION_PASS','CHOOSE_FACTION','SELECT_BOOSTER','RESOLVE_INCOME','FINISH_INCOME'].includes(type)?{playerId:str,revision:nat}:{playerId:str,turn:nat,revision:['BUILD_MINE','RESOLVE_POWER'].includes(type)?optional(nat):nat};
 shape({...timing,...requestFields[type],tokens:optional(array(nat)),useBrainstone:optional(bool),holdTurn:optional(bool)})(v,path);
};
const oneOrString:Check=(v,p)=>{if(v!==null)str(v,p);};
const income=record(nat),incomeSnapshot=shape({resources,power});
const stateShape=shape({
 factionAuction:optional(shape({version:one([1]),revision:nat,round:integer(1,4),status:one(['bidding','choosing','complete']),order:array(str),candidates:array(one(FACTIONS.map(f=>f.id))),passed:array(str),currentPlayerId:str,leaderId:oneOrString,bid:nat,choices:array(shape({playerId:str,factionId:one(FACTIONS.map(f=>f.id)),bid:nat}))})),
 schemaVersion:one([1]),
 map:shape({schemaVersion:one([1,2]),rulesMode:one(['base','lost-fleet']),playerCount:one([2,3,4]),mostAsteroids:optional(bool),sectors:array(shape({id:str,face:one(['standard','solid','outlined','a','b']),kind:optional(one(['Main','DeepSpace','Interspace'])),center:pos,rotation:one([0,60,120,180,240,300])}))}),
 players:array(shape({id:str,number:integer(1,4),factionId:one(FACTIONS.map(f=>f.id)),color:str,resources,research:shape(Object.fromEntries(TRACKS.map(t=>[t,integer(0,5)]))),power,gaiaPower:nat,gaiaformers:shape({available:integer(0,3),discarded:integer(0,3)}),supply:shape({mine:integer(0,8),planetaryInstitute:integer(0,1),tradingStation:integer(0,4),researchLab:integer(0,3),academy:integer(0,2)})})),
 playerOrder:array(str),firstPlayerId:str,
 structures:array(shape({id:str,ownerId:str,type:structure,position:pos,shared:optional(bool),lost:optional(bool),academy:optional(academy)})),
 planetOverrides:array(shape({position:pos,planet:one(['gaia','lost'])})),gaiaformersOnBoard:array(piece),spaceStations:array(piece),powerRings:array(piece),
 terraforming:shape({colorOrder:array(one(PLANET_WHEEL)),expensivePlanets:record(array(one(PLANET_WHEEL)))}),
 action:shape({currentPlayerId:str,turn:nat,pendingPower:array(shape({playerId:str,power:nat}))}),
 placement:shape({steps:array(shape({ownerId:str,structureType:structure,targetPlanet:one(Object.keys(PLANET_NAMES)),stage:one(['first-mine','second-mine','xenos-extra','expansion','ivits'])})),index:nat,status:one(['placing','complete'])}),
 round:shape({number:integer(1,6),phase:one(['faction-auction','initial-placement','booster-selection','income','gaia','action','ended']),revision:nat,boosterOrder:array(str),availableBoosters:array(str),selectedBoosters:record(str),incomeApplied:bool,gaiaComplete:bool,pendingIncome:array(shape({id:str,playerId:str,source:str,kind:one(['charge','tokens']),amount:nat})),incomeRecords:array(shape({playerId:str,sources:array(shape({id:str,name:str,income})),before:incomeSnapshot,after:incomeSnapshot}))}),
 main:shape({holdTurn:bool,postAction:bool,revision:nat,passed:array(str),used:array(str),pending:array(pending),
  technologies:record(array(shape({id:tech,covered:bool,covers:optional(tech)}))),technologySlots:array(shape({id:tech,track:optional(track),ship:optional(one(SHIPS)),advanced:optional(bool),remaining:nat})),
  federationSupply:record(nat),reservedFederation:federation,federationTokens:record(array(shape({id:federation,green:bool,source:str}))),federations:array(shape({ownerId:str,structures:array(str),satellites:array(pos),stations:array(pos)})),
  explored:record(array(one(SHIPS))),shipSlots:record(array(str)),artifacts:array(artifact),ownedArtifacts:record(array(artifact)),virtualMines:record(array(one(['asteroid','proto']))),gaiaFormers:record(integer(0,3)),academy:record(array(academy)),economySide:one(['A','B']),roundScoring:array(str),finalScoring:array(str),finalScores:record(signed),tinkerTiles:record(array(tinker)),tinkerSelected:record(tinker)}),
 history:optional(array(shape({id:integer(1),round:integer(1,6),turn:nat,playerId:str,type:str,label:str,position:optional(pos),request:optional(validateRecordedRequest),changes:array(shape({playerId:str,resources:record(signed),powerBefore:array(nat),powerAfter:array(nat)}))}))),
});

/** Structural and cross-field integrity, not proof of a legal past game. */
export function validateGameState(value:unknown):asserts value is GameState {
 stateShape(value,'gameState');
 const s=value as GameState;
 const check:typeof requireState=requireState;
 const unique=(items:readonly unknown[],path:string)=>check(new Set(items).size===items.length,path,'중복 항목이 있습니다.');
 const ids=s.players.map(p=>p.id),owner=(id:string,path:string)=>check(ids.includes(id),path,`없는 플레이어 ${id}`);
 const permutation=(items:string[],path:string)=>{unique(items,path);check(items.length===ids.length&&ids.every(id=>items.includes(id)),path,'모든 플레이어가 한 번씩 있어야 합니다.');};
 validateAssignments(s.map.rulesMode,s.players);
 check(s.players.length===s.map.playerCount,'players','맵 인원과 다릅니다.');unique(s.players.map(p=>p.number),'players.number');
 permutation(s.playerOrder,'playerOrder');permutation(s.round.boosterOrder,'round.boosterOrder');owner(s.firstPlayerId,'firstPlayerId');owner(s.action.currentPlayerId,'action.currentPlayerId');
 const errors=validateMap(s.map);check(!errors.length,'map',errors.join(' '));
 const cells=new Map(getCells(s.map).map(c=>[key(c),c]));
 const onBoard=(p:{q:number;r:number},path:string)=>check(cells.has(key(p)),path,'맵 밖 좌표입니다.');
 for(const name of ['technologies','federationTokens','explored','ownedArtifacts','virtualMines','gaiaFormers','academy','tinkerTiles'] as const)permutation(Object.keys(s.main[name]),`main.${name}`);
 for(const [path,items] of [['passed',s.main.passed],['used',s.main.used]] as const)unique(items,`main.${path}`);
 s.main.passed.forEach(id=>owner(id,'main.passed'));
 for(const queue of [s.action.pendingPower,s.main.pending,s.round.pendingIncome,s.round.incomeRecords])for(const x of queue)owner(x.playerId,'pending/income.playerId');
 for(const p of s.main.pending)if(p.kind==='charge')check(p.powerOptions?.length,'main.pending.powerOptions','충전 후보가 없습니다.');
 for(const name of ['finalScores','tinkerSelected'] as const)for(const id of Object.keys(s.main[name]))owner(id,`main.${name}`);
 unique(s.structures.map(x=>x.id),'structures.id');
 const planet=(position:{q:number;r:number})=>s.planetOverrides.find(x=>key(x.position)===key(position))?.planet??cells.get(key(position))?.planet;
 for(const x of s.structures){
  check(planet(x.position)&&planet(x.position)!=='transdim','structures.position','건물을 놓을 행성이 아닙니다.');
  const colocated=s.structures.filter(y=>key(y.position)===key(x.position));
  if(x.shared)check(colocated.length===2&&colocated.some(y=>!y.shared&&y.ownerId!==x.ownerId),'structures.shared','공유 대상 구조물이 없습니다.');
  else check(colocated.filter(y=>!y.shared).length===1,'structures.position','구조물이 중복되었습니다.');
  if(x.lost)check(x.type==='mine'&&!x.shared&&planet(x.position)==='lost','structures.lost','잃어버린 행성 광산 정보가 다릅니다.');
 }
 for(const x of s.structures){owner(x.ownerId,'structures.ownerId');onBoard(x.position,'structures.position');check(x.type==='academy'?!!x.academy:x.academy===undefined,'structures.academy','학원 종류와 구조물이 맞지 않습니다.');if(x.shared)check(s.players.find(p=>p.id===x.ownerId)?.factionId==='lantids'&&x.type==='mine','structures.shared','공유 광산은 란티다만 사용할 수 있습니다.');}
 const stock={mine:8,planetaryInstitute:1,tradingStation:4,researchLab:3,academy:2};
 for(const p of s.players){
  check(p.factionId==='taklons'||p.power.brainstone===null,`players.${p.id}.power.brainstone`,'타클론만 브레인스톤을 가집니다.');
  for(const type of Object.keys(stock) as (keyof typeof stock)[])check(p.supply[type]+s.structures.filter(x=>x.ownerId===p.id&&x.type===type&&!x.lost).length===stock[type],`players.${p.id}.supply.${type}`,'공급과 맵의 구조물 수가 맞지 않습니다.');
  const built=s.structures.filter(x=>x.ownerId===p.id&&x.type==='academy').map(x=>x.academy!);unique(s.main.academy[p.id],`main.academy.${p.id}`);check(built.length===s.main.academy[p.id].length&&built.every(a=>s.main.academy[p.id].includes(a)),`main.academy.${p.id}`,'맵의 학원과 맞지 않습니다.');
  unique(s.main.explored[p.id],`main.explored.${p.id}`);check(s.main.explored[p.id].length<=3,`main.explored.${p.id}`,'탐사 셔틀은 최대 3개입니다.');
  unique(s.main.technologies[p.id].map(t=>t.id),`main.technologies.${p.id}`);
  for(const t of s.main.technologies[p.id])if(t.covers)check(t.covers!==t.id&&!t.covered&&s.main.technologies[p.id].some(b=>b.id===t.covers&&b.covered),`main.technologies.${p.id}.covers`,'덮은 일반 기술이 없습니다.');
  unique(s.main.tinkerTiles[p.id],`main.tinkerTiles.${p.id}`);
 }
 for(const t of TRACKS)check(s.players.filter(p=>p.research[t]===5).length<=1,`research.${t}`,'5단계는 한 플레이어만 차지합니다.');
 for(const name of ['gaiaformersOnBoard','spaceStations','powerRings'] as const){unique(s[name].map(x=>key(x.position)),name);for(const x of s[name]){owner(x.ownerId,`${name}.ownerId`);onBoard(x.position,`${name}.position`);}}
 unique(s.planetOverrides.map(x=>key(x.position)),'planetOverrides');s.planetOverrides.forEach(x=>onBoard(x.position,'planetOverrides.position'));
 for(const x of s.planetOverrides)check(x.planet==='gaia'?cells.get(key(x.position))?.planet==='transdim':!cells.get(key(x.position))?.planet,'planetOverrides.planet','원래 행성과 변환 결과가 맞지 않습니다.');
 for(const x of s.gaiaformersOnBoard)check(cells.get(key(x.position))?.planet==='transdim'&&!s.structures.some(y=>key(y.position)===key(x.position)),'gaiaformersOnBoard','가이아포머가 놓일 차원 변형 행성이 아닙니다.');
 for(const x of s.spaceStations)check(s.players.find(p=>p.id===x.ownerId)?.factionId==='ivits'&&!planet(x.position),'spaceStations','하이브의 빈 우주 정거장이 아닙니다.');
 for(const x of s.powerRings)check(s.players.find(p=>p.id===x.ownerId)?.factionId==='moweyds'&&s.structures.some(y=>y.ownerId===x.ownerId&&key(y.position)===key(x.position)),'powerRings','모웨이드 소유 구조물의 링이 아닙니다.');
 for(const f of s.main.federations){owner(f.ownerId,'federations.ownerId');unique(f.structures,'federations.structures');for(const id of f.structures)check(s.structures.some(x=>x.id===id&&x.ownerId===f.ownerId),'federations.structures','소유 구조물이 없습니다.');for(const p of [...f.satellites,...f.stations])onBoard(p,'federations.position');}
 const ships=s.map.sectors.filter(t=>t.kind==='Interspace'&&SHIPS.includes(t.id)).map(t=>t.id);
 check(Object.keys(s.main.shipSlots).length===SHIPS.length&&SHIPS.every(id=>Object.hasOwn(s.main.shipSlots,id)),'main.shipSlots','함선 슬롯 구성이 잘못되었습니다.');
 for(const ship of SHIPS){const slots=s.main.shipSlots[ship];unique(slots,`main.shipSlots.${ship}`);slots.forEach(id=>owner(id,`main.shipSlots.${ship}`));const explored=ids.filter(id=>s.main.explored[id].includes(ship));check(slots.length===explored.length&&explored.every(id=>slots.includes(id))&&(!slots.length||ships.includes(ship)),`main.shipSlots.${ship}`,'탐사 기록과 함선 슬롯이 맞지 않습니다.');}
 unique(s.main.technologySlots.map(t=>t.id),'main.technologySlots');for(const t of s.main.technologySlots){check(t.remaining<=(t.advanced?1:ids.length),'main.technologySlots.remaining','기술 공급 한도를 넘었습니다.');if(t.ship)check(ships.includes(t.ship),'main.technologySlots.ship','맵에 없는 함선입니다.');}
 for(const id of Object.keys(s.main.federationSupply)){const parts=id.split(':');check(parts.length===1?Object.hasOwn(FEDERATIONS,id):parts.length===2&&ships.includes(parts[0])&&Object.hasOwn(FEDERATIONS,parts[1]),'main.federationSupply','알 수 없는 공급 ID입니다.');}
 unique([...s.main.artifacts,...Object.values(s.main.ownedArtifacts).flat()],'artifacts');
 for(const [name,items,pool,count] of [['roundScoring',s.main.roundScoring,roundScoringPool(s.map.rulesMode),6],['finalScoring',s.main.finalScoring,finalScoringPool(s.map.rulesMode),2]] as const){unique(items,`main.${name}`);check(items.length===count&&items.every(id=>pool.includes(id)),`main.${name}`,'점수 타일 구성이 올바르지 않습니다.');}
 const boosters=[...s.round.availableBoosters,...Object.values(s.round.selectedBoosters)];unique(boosters,'round.boosters');check(boosters.every(id=>BOOSTERS.some(b=>b.id===id&&(s.map.rulesMode==='lost-fleet'||!b.expansion))),'round.boosters','알 수 없는 부스터입니다.');Object.keys(s.round.selectedBoosters).forEach(id=>owner(id,'round.selectedBoosters'));
 check(s.placement.index<=s.placement.steps.length&&(s.placement.status==='complete'?s.placement.index===s.placement.steps.length:s.placement.index<s.placement.steps.length),'placement.index','배치 진행 상태와 맞지 않습니다.');s.placement.steps.forEach(x=>owner(x.ownerId,'placement.steps.ownerId'));
 check((s.placement.status==='placing')===(['initial-placement','faction-auction'].includes(s.round.phase)),'round.phase','시작 구조물 배치 상태와 맞지 않습니다.');
 if(s.round.phase!=='ended')for(const p of s.players)check(p.resources.vp>=0,'players.resources.vp','종료 전 승점은 음수가 될 수 없습니다.');
 if(s.factionAuction){
  const a=s.factionAuction;permutation(a.order,'factionAuction.order');unique(a.candidates,'factionAuction.candidates');unique(a.passed,'factionAuction.passed');unique(a.choices.map(c=>c.playerId),'factionAuction.choices.playerId');unique(a.choices.map(c=>c.factionId),'factionAuction.choices.factionId');
  check(a.candidates.length===ids.length&&s.players.every(p=>a.candidates.includes(p.factionId)),'factionAuction.candidates','종족 후보 구성이 다릅니다.');
  check(a.round===Math.min(a.choices.length+1,ids.length),'factionAuction.round','경매 횟수가 선택 내역과 다릅니다.');
  if(a.leaderId===null)check(a.bid===0,'factionAuction.bid','입찰자 없이 입찰액이 있습니다.');
  if(a.status==='choosing'&&a.leaderId!==null)check(a.currentPlayerId===a.leaderId,'factionAuction.currentPlayerId','최고 입찰자가 선택해야 합니다.');
  const picked=a.choices.map(c=>c.playerId);a.choices.forEach(c=>{owner(c.playerId,'factionAuction.choices');check(a.candidates.includes(c.factionId),'factionAuction.choices','후보에 없는 종족입니다.');});
  owner(a.currentPlayerId,'factionAuction.currentPlayerId');if(a.leaderId!==null){owner(a.leaderId,'factionAuction.leaderId');check(!a.passed.includes(a.leaderId)&&!picked.includes(a.leaderId),'factionAuction.leaderId','유효하지 않은 최고 입찰자입니다.');}
  a.passed.forEach(id=>{owner(id,'factionAuction.passed');check(!picked.includes(id),'factionAuction.passed','선택 완료 플레이어입니다.');});
  check((a.status==='complete')===(picked.length===ids.length),'factionAuction.status','선택 완료 상태가 다릅니다.');
  check((a.status!=='complete')===(s.round.phase==='faction-auction'),'factionAuction.status','게임 단계가 다릅니다.');
  if(a.status!=='complete'){check(!picked.includes(a.currentPlayerId)&&!a.passed.includes(a.currentPlayerId),'factionAuction.currentPlayerId','선택할 수 없는 플레이어입니다.');check(!s.structures.length&&!s.placement.index&&!s.round.incomeApplied,'factionAuction','비딩 중 배치 또는 수입이 진행되었습니다.');}
  else for(const c of a.choices)check(s.players.find(p=>p.id===c.playerId)?.factionId===c.factionId,'factionAuction.choices','선택한 종족과 다릅니다.');
 }else check(s.round.phase!=='faction-auction','round.phase','비딩 상태가 없습니다.');
 unique(s.terraforming.colorOrder,'terraforming.colorOrder');check(s.terraforming.colorOrder.length===7,'terraforming.colorOrder','행성 색상 7개가 필요합니다.');
 for(const [id,planets] of Object.entries(s.terraforming.expensivePlanets)){owner(id,'terraforming.expensivePlanets');unique(planets,'terraforming.expensivePlanets');check(planets.length===3,'terraforming.expensivePlanets','고비용 행성 3종이 필요합니다.');}
 for(const p of s.players)if(['moweyds','tinkeroids'].includes(p.factionId))check(s.terraforming.expensivePlanets[p.id]?.length===3,'terraforming.expensivePlanets','종족 테라포밍 표가 없습니다.');
 let previous=0;for(const h of s.history??[]){check(h.id>previous,'history.id','기록 순서가 올바르지 않습니다.');previous=h.id;owner(h.playerId,'history.playerId');h.changes.forEach(c=>owner(c.playerId,'history.changes'));if(h.request)check(h.request.type===h.type&&('ownerId' in h.request?h.request.ownerId:h.request.playerId)===h.playerId,'history.request','행동 기록과 요청이 다릅니다.');}
}
