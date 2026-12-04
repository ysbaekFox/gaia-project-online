/** Version 2: named channels, fixed scales, relative owners, explicit hex graph.
 * No feature hashing. Legacy encoding.ts/action-encoding.ts intentionally stay frozen. */
import {observeGame,OBSERVATION_VERSION} from './observation.ts';
import type {GameState} from '../game/setup.ts';
import {applyInitialPlacement} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction} from '../game/actions.ts';
import {previewMainAction,PUBLIC_SPACES,FREE_ACTIONS} from '../game/main-actions.ts';
import {previewBuildMine} from '../game/build-mine.ts';
import {firstRoundIncome} from '../game/round.ts';
import {FACTIONS,STRUCTURE_NAMES} from '../game/factions.ts';
import {TRACKS,SHIPS,TECH_NAMES,FEDERATIONS,ARTIFACTS} from '../game/main-state.ts';
import {BOOSTERS} from '../game/boosters.ts';
import {ROUND_SCORING_TILES,FINAL_SCORING_TILES} from '../game/scoring-tiles.ts';
import {PLANET_WHEEL} from '../game/terraforming.ts';
import {getCells} from '../map/state.ts';
import {key,DIRECTIONS} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {structurePower} from '../game/effects.ts';

export const STRUCTURED_ENCODER='structured-state-v2';
export const STRUCTURED_ACTION_ENCODER='structured-action-v2';
export const MAX_CELLS=256;
const resources=['ore','credits','knowledge','qic','vp'] as const;
const scales={ore:15,credits:30,knowledge:15,qic:10,vp:250,charge:20,tokens:20,tokensIII:20,power:20,gaiaformers:3};
const income=[...resources,'charge','tokens','tokensIII'] as const;
const structures=Object.keys(STRUCTURE_NAMES).sort() as (keyof typeof STRUCTURE_NAMES)[];
const planets=['empty',...PLANET_WHEEL,'gaia','transdim','asteroid','proto','lost'];
const techs=Object.keys(TECH_NAMES).sort(),federations=Object.keys(FEDERATIONS).sort();
const specials=[...new Set([...techs,...FACTIONS.map(f=>f.id),'booster-terraform','booster-range','booster-gaia','academy-qic'])].sort();
const tinkers=['charge','terraform','qic','terraform3','qic3','knowledge3'];
const phases=['initial-placement','booster-selection','income','action','gaia','ended'];
const pendingKinds=['technology','research','mine','gaia','range','federation-token','rescore','lost-planet','gaia-return','tinker','charge'];
const types=['place-initial-structure','BUILD_MINE','RESOLVE_POWER','SELECT_BOOSTER','RESOLVE_INCOME','FINISH_INCOME','RESEARCH','UPGRADE','GAIA_PROJECT','PUBLIC_ACTION','SPECIAL_ACTION','PASS','EXPLORE','ARTIFACT','FORM_FEDERATION','FREE_ACTION','CHOOSE_TECH','CHOOSE_RESEARCH','CHOOSE_MINE','CHOOSE_GAIA','CHOOSE_RANGE','CHOOSE_FEDERATION','CHOOSE_RESCORE','CHOOSE_LOST_PLANET','GAIA_RETURN','CHOOSE_TINKER','CHOOSE_CHARGE','END_TURN'];
const ids=[...new Set([...techs,...federations,...ARTIFACTS,...specials,...tinkers,...FREE_ACTIONS,...PUBLIC_SPACES.map(a=>a.id),...BOOSTERS.map(b=>b.id)])].sort();
function playerFields(){return ['present','active','first','mainTurn','passed','passOrder','turnOrder','boosterOrder','remainingIncome','gaiaPower','formerAvailable','formerDiscarded','formerGaiaArea','shuttles','federations','virtualMines','academy/knowledge','academy/qic',...resources.map(k=>`resource/${k}`),...income.map(k=>`income/${k}`),...income.map(k=>`pendingIncome/${k}`),...TRACKS.flatMap(t=>[`research/${t}`,`advance/${t}`]),...structures.map(k=>`supply/${k}`),...FACTIONS.map(f=>`faction/${f.id}`),...[0,1,2].map(i=>`power/${i}`),...['none','0','1','2','gaia'].map(b=>`brainstone/${b}`),...techs.flatMap(t=>[`tech/${t}/owned`,`tech/${t}/covered`,`tech/${t}/used`]),...specials.map(id=>`specialUsed/${id}`),...federations.flatMap(id=>[`federation/${id}/count`,`federation/${id}/green`]),...SHIPS.flatMap(id=>[`ship/${id}/entered`,`ship/${id}/slot`]),...ARTIFACTS.map(id=>`artifact/${id}`),...BOOSTERS.map(b=>`booster/${b.id}`),...FINAL_SCORING_TILES.map(t=>`objective/${t.id}`),...tinkers.flatMap(t=>[`tinker/${t}/available`,`tinker/${t}/selected`]),...planets.map(p=>`virtual/${p}`),...PLANET_WHEEL.map(p=>`expensive/${p}`)];}
export const GLOBAL_FIELDS=['round','players','expansion','economyB','holdTurn','postAction','incomeApplied','gaiaComplete','placementIndex','pendingPowerCount','powerOffer','navigation','rangeBonus','orePerStep',...phases.map(p=>`phase/${p}`),...PLANET_WHEEL.map(p=>`wheel/${p}`),...PUBLIC_SPACES.flatMap(a=>[`public/${a.id}/present`,`public/${a.id}/used`]),...BOOSTERS.map(b=>`booster/${b.id}/available`),...techs.flatMap(t=>['present','remaining','advanced',...TRACKS,...SHIPS].map(k=>`slot/${t}/${k}`)),...federations.flatMap(t=>['public','reserved',...SHIPS].map(k=>`federation/${t}/${k}`)),...ARTIFACTS.map(id=>`artifact/${id}/available`),...Array.from({length:6},(_,i)=>ROUND_SCORING_TILES.map(t=>`round/${i}/${t.id}`)).flat(),...FINAL_SCORING_TILES.map(t=>`final/${t.id}`),...Array.from({length:4},(_,i)=>playerFields().map(k=>`p${i}/${k}`)).flat(),...Array.from({length:8},(_,i)=>['present',...pendingKinds.map(k=>`kind/${k}`),...Array.from({length:4},(_,j)=>`owner/${j}`),'optional','lowest',...TRACKS.map(t=>`track/${t}`),...['steps','range','free','asteroid','unlimited','gaiaPhase'].map(k=>`bonus/${k}`)].map(k=>`pending/${i}/${k}`)).flat()];
export const CELL_FIELDS=['present','q','r',...Array.from({length:6},(_,i)=>`neighbor/${i}`),...planets.map(p=>`planet/${p}`),...['Main','DeepSpace','Interspace'].map(k=>`kind/${k}`),...SHIPS.map(id=>`ship/${id}`),...Array.from({length:32},(_,i)=>`sector/${i}`),'mine/legal','mine/steps','mine/rangeDistance','mine/orePerStep','mine/costKnown',...Object.keys(scales).map(k=>`mine/cost/${k}`),'mine/shared','mine/reward/knowledge','mine/reward/vp','cheapTrading','nearbyPower',...Array.from({length:4},(_,i)=>[...structures.map(t=>`structure/${t}`),'shared','power','federated','federationGroup','satellite','former','station','ring','distance','nearbyPower'].map(k=>`p${i}/${k}`)).flat()];
export const ACTION_FIELDS=[...types.map(t=>`type/${t}`),...ids.map(id=>`id/${id}`),...techs.map(id=>`cover/${id}`),...TRACKS.map(t=>`track/${t}`),...structures.map(t=>`to/${t}`),...SHIPS.map(t=>`ship/${t}`),...['technology','ore','credits','knowledge','qic'].map(k=>`exchange/${k}`),'income/charge','income/tokens','income/amount','noTrack','accept','useBrainstone','count','option','index','position/q','position/r','hasPosition','academy/knowledge','academy/qic',...['mine','gaia','explore'].map(t=>`range/${t}`),...[0,1,2].map(i=>`tokens/${i}`),...Object.keys(scales).map(k=>`cost/${k}`),'costKnown',...Array.from({length:4},(_,i)=>[...resources.map(k=>`resource/${k}`),...income.map(k=>`income/${k}`),...TRACKS.map(k=>`research/${k}`),...[0,1,2].map(k=>`power/${k}`),'gaiaPower','formerAvailable','formerDiscarded','pendingPower'].map(k=>`delta/p${i}/${k}`)).flat(),...Array.from({length:MAX_CELLS},(_,i)=>['target','federationStructure','satellite'].map(k=>`cell/${i}/${k}`)).flat()];
export const STRUCTURED_LAYOUT={encoderVersion:STRUCTURED_ENCODER,actionEncoderVersion:STRUCTURED_ACTION_ENCODER,globalFields:GLOBAL_FIELDS,cellFields:CELL_FIELDS,actionFields:ACTION_FIELDS,maxCells:MAX_CELLS,globalSize:GLOBAL_FIELDS.length,cellSize:CELL_FIELDS.length,vectorSize:GLOBAL_FIELDS.length+MAX_CELLS*CELL_FIELDS.length,actionVectorSize:ACTION_FIELDS.length};
const fieldMaps=new Map<string[],Map<string,number>>();
function writer(fields:string[],vector=Array<number>(fields.length).fill(0),offset=0){let indices=fieldMaps.get(fields);if(!indices){indices=new Map(fields.map((k,i)=>[k,i]));fieldMaps.set(fields,indices);}const offsets=indices;return {vector,set:(name:string,value:number|boolean|undefined)=>{if(!offsets.has(name))throw new Error(`인코더에 정의되지 않은 필드: ${name}`);const n=Number(value??0);if(!Number.isFinite(n))throw new Error(`유한하지 않은 필드: ${name}`);vector[offset+offsets.get(name)!]=n;}};}
const incomeTotals=(s:GameState,id:string)=>{const p=s.players.find(p=>p.id===id)!,out=Object.fromEntries(income.map(k=>[k,0]));for(const x of firstRoundIncome(s,p))for(const k of income)out[k]+=x.income[k]??0;if(p.factionId==='gleens'&&!s.main.academy[id].includes('qic')){out.ore+=out.qic;out.qic=0;}return out;};
export function encodeStructuredGame(s:GameState,perspective?:string){
 const o=observeGame(s,perspective),vector=Array<number>(STRUCTURED_LAYOUT.vectorSize).fill(0),{set}=writer(GLOBAL_FIELDS,vector),board=[...o.board].sort((a,b)=>a.q-b.q||a.r-b.r);
 if(board.length>MAX_CELLS||s.main.pending.length>8)throw new Error('구조화 인코더 용량 초과: 새 버전이 필요합니다.');
 set('round',s.round.number/6);set('players',s.players.length/4);set('expansion',s.map.rulesMode==='lost-fleet');set('economyB',s.main.economySide==='B');set('holdTurn',s.main.holdTurn);set('postAction',s.main.postAction);set('incomeApplied',s.round.incomeApplied);set('gaiaComplete',s.round.gaiaComplete);set('placementIndex',s.placement.index/12);set('pendingPowerCount',s.action.pendingPower.length/4);set('powerOffer',s.action.pendingPower[0]?.power/20||0);set('navigation',o.movement.researchRange/5);set('rangeBonus',o.movement.technologyRangeBonus/3);set('orePerStep',o.movement.orePerTerraformStep/3);set(`phase/${s.round.phase}`,1);
 for(const [i,p] of s.terraforming.colorOrder.entries())set(`wheel/${p}`,(i+1)/7);
 for(const a of o.publicActions){set(`public/${a.id}/present`,1);set(`public/${a.id}/used`,a.used);}
 for(const id of s.round.availableBoosters)set(`booster/${id}/available`,1);
 for(const t of s.main.technologySlots){for(const [k,v] of Object.entries({present:1,remaining:t.remaining/4,advanced:!!t.advanced}))set(`slot/${t.id}/${k}`,v);if(t.track)set(`slot/${t.id}/${t.track}`,1);if(t.ship)set(`slot/${t.id}/${t.ship}`,1);}
 for(const [id,n] of Object.entries(s.main.federationSupply)){const [a,b]=id.split(':');set(`federation/${b??a}/${b?a:'public'}`,n/3);}set(`federation/${s.main.reservedFederation}/reserved`,1);
 for(const id of s.main.artifacts)set(`artifact/${id}/available`,1);
 s.main.roundScoring.forEach((id,i)=>set(`round/${i}/${id}`,1));for(const id of s.main.finalScoring)set(`final/${id}`,1);
 o.state.players.forEach((p,i)=>{const put=(k:string,v:number|boolean|undefined)=>set(`p${i}/${k}`,v),d=o.players[i];put('present',1);put('active',p.id===o.activePlayerId);put('first',p.id===s.firstPlayerId);put('mainTurn',p.id===s.action.currentPlayerId);put('passed',s.main.passed.includes(p.id));put('passOrder',(s.main.passed.indexOf(p.id)+1)/4);put('turnOrder',(s.playerOrder.indexOf(p.id)+1)/4);put('boosterOrder',(s.round.boosterOrder.indexOf(p.id)+1)/4);put('remainingIncome',(6-s.round.number+(!s.round.incomeApplied?1:0))/6);
  for(const k of resources)put(`resource/${k}`,p.resources[k]/scales[k]);for(const k of income)put(`income/${k}`,d.income.afterFactionConversion[k]/scales[k]);for(const k of income)put(`pendingIncome/${k}`,s.round.pendingIncome.filter(x=>x.playerId===p.id&&x.kind===k).reduce((n,x)=>n+x.amount,0)/scales[k]);
  for(const t of d.research){put(`research/${t.track}`,t.level/5);put(`advance/${t.track}`,t.canAdvance);}for(const t of structures)put(`supply/${t}`,p.supply[t]/8);put(`faction/${p.factionId}`,1);p.power.bowls.forEach((n,j)=>put(`power/${j}`,n/20));put(`brainstone/${p.power.brainstone??'none'}`,1);put('gaiaPower',p.gaiaPower/20);put('formerAvailable',p.gaiaformers.available/3);put('formerDiscarded',p.gaiaformers.discarded/3);put('formerGaiaArea',s.main.gaiaFormers[p.id]/3);for(const planet of planets)put(`virtual/${planet}`,s.main.virtualMines[p.id].filter(t=>t===planet).length/8);put('shuttles',d.availableShuttles/3);put('federations',s.main.federations.filter(f=>f.ownerId===p.id).length/5);put('virtualMines',s.main.virtualMines[p.id].length/8);for(const a of s.main.academy[p.id])put(`academy/${a}`,1);
  for(const t of s.main.technologies[p.id]){put(`tech/${t.id}/owned`,1);put(`tech/${t.id}/covered`,t.covered);put(`tech/${t.id}/used`,s.main.used.includes(`${p.id}:${t.id}`));}for(const id of specials)put(`specialUsed/${id}`,s.main.used.includes(`${p.id}:${id}`));
  for(const id of federations){const ts=s.main.federationTokens[p.id].filter(t=>t.id===id);put(`federation/${id}/count`,ts.length/5);put(`federation/${id}/green`,ts.filter(t=>t.green).length/5);}for(const ship of SHIPS){put(`ship/${ship}/entered`,s.main.explored[p.id].includes(ship));put(`ship/${ship}/slot`,(s.main.shipSlots[ship].indexOf(p.id)+1)/4);}
  for(const id of s.main.ownedArtifacts[p.id])put(`artifact/${id}`,1);if(s.round.selectedBoosters[p.id])put(`booster/${s.round.selectedBoosters[p.id]}`,1);for(const t of d.finalObjectives)put(`objective/${t.id}`,t.value/30);for(const t of s.main.tinkerTiles[p.id])put(`tinker/${t}/available`,1);if(s.main.tinkerSelected[p.id])put(`tinker/${s.main.tinkerSelected[p.id]}/selected`,1);for(const t of s.terraforming.expensivePlanets[p.id]??[])put(`expensive/${t}`,1);
 });
 s.main.pending.forEach((p,i)=>{const put=(k:string,v:number|boolean|undefined)=>set(`pending/${i}/${k}`,v);put('present',1);put(`kind/${p.kind}`,1);put(`owner/${o.relativePlayers.indexOf(p.playerId)}`,1);put('optional',p.optional);put('lowest',p.lowest);if(p.track)put(`track/${p.track}`,1);for(const k of ['steps','range','free','asteroid','unlimited','gaiaPhase'] as const)put(`bonus/${k}`,p.bonus?.[k]);});
 const indices=new Map(board.map((c,i)=>[key(c),i])),sectors=[...new Set(board.map(c=>c.sectorId))].sort();if(sectors.length>32)throw new Error('섹터 용량 초과');
 // These quantities depend on the player/state, not the individual hex.
 const playerBoard=o.relativePlayers.map(id=>{
  const xs=s.structures.filter(x=>x.ownerId===id),byCell=new Map<string,typeof xs>();
  for(const x of xs){const list=byCell.get(key(x.position))??[];list.push(x);byCell.set(key(x.position),list);}
  const feds=s.main.federations.filter(f=>f.ownerId===id).map(f=>({
   sortKey:s.structures.filter(x=>f.structures.includes(x.id)).map(x=>key(x.position)).sort().join(';'),
   structures:new Set(f.structures),satellites:new Set(f.satellites.map(key)),stations:new Set(f.stations.map(key)),
  })).sort((a,b)=>a.sortKey.localeCompare(b.sortKey));
  const positions=(list:GameState['spaceStations'])=>new Set(list.filter(x=>x.ownerId===id).map(x=>key(x.position)));
  return {xs,byCell,feds,power:new Map(xs.map(x=>[x.id,structurePower(s,x)])),
   origins:[...xs,...s.spaceStations.filter(x=>x.ownerId===id)],
   markers:{former:positions(s.gaiaformersOnBoard),station:positions(s.spaceStations),ring:positions(s.powerRings)}};
 });
 board.forEach((c,i)=>{const {set:put}=writer(CELL_FIELDS,vector,GLOBAL_FIELDS.length+i*CELL_FIELDS.length);put('present',1);put('q',c.q/20);put('r',c.r/20);DIRECTIONS.forEach((d,j)=>put(`neighbor/${j}`,(indices.get(key({q:c.q+d.q,r:c.r+d.r}))??-1)+1));put(`planet/${c.planet??'empty'}`,1);put(`kind/${c.kind}`,1);put(`sector/${sectors.indexOf(c.sectorId)}`,1);if(c.spaceshipId)put(`ship/${c.spaceshipId}`,1);put('mine/legal',c.mine.legal);put('mine/steps',(c.mine.cost?.terraforming.steps??0)/3);put('mine/rangeDistance',(c.mine.cost?.range.distance??0)/20);put('mine/orePerStep',(c.mine.cost?.terraforming.orePerStep??0)/3);put('mine/costKnown',!!c.mine.cost);for(const k of Object.keys(scales) as (keyof typeof scales)[])put(`mine/cost/${k}`,Number(c.mine.cost?.total[k as keyof NonNullable<typeof c.mine.cost>['total']]??0)/scales[k]);put('mine/shared',c.mine.shared);put('mine/reward/knowledge',c.mine.rewards?.knowledge??0);put('mine/reward/vp',c.mine.rewards?.vp??0);put('cheapTrading',c.cheapTradingNeighbor);put('nearbyPower',c.nearbyOpponents.reduce((n,x)=>n+x.power,0)/20);
  playerBoard.forEach(({xs,byCell,feds,power,origins,markers},j)=>{
   const pos=key(c),here=byCell.get(pos)??[];
   for(const t of structures)put(`p${j}/structure/${t}`,here.some(x=>x.type===t));
   put(`p${j}/shared`,here.some(x=>x.shared));put(`p${j}/power`,here.reduce((n,x)=>n+power.get(x.id)!,0)/4);
   put(`p${j}/federated`,here.some(x=>feds.some(f=>f.structures.has(x.id))));
   put(`p${j}/federationGroup`,(feds.findIndex(f=>here.some(x=>f.structures.has(x.id))||f.satellites.has(pos)||f.stations.has(pos))+1)/8);
   put(`p${j}/satellite`,feds.some(f=>f.satellites.has(pos)));
   for(const name of ['former','station','ring'] as const)put(`p${j}/${name}`,markers[name].has(pos));
   put(`p${j}/distance`,origins.length?Math.min(...origins.map(x=>distance(x.position,c)))/20:1);
   put(`p${j}/nearbyPower`,xs.filter(x=>distance(x.position,c)<=2).reduce((n,x)=>n+power.get(x.id)!,0)/20);
  });
 });
 return {version:STRUCTURED_ENCODER,observationVersion:OBSERVATION_VERSION,vector,perspective:o.perspective,relativePlayers:o.relativePlayers};
}
function actionContext(s:GameState){
 const board=getCells(s.map).sort((a,b)=>a.q-b.q||a.r-b.r);
 if(board.length>MAX_CELLS)throw new Error('맵 용량 초과');
 const totals=new WeakMap<GameState,Map<string,ReturnType<typeof incomeTotals>>>();
 return {board,totals:(state:GameState,id:string)=>{let players=totals.get(state);if(!players){players=new Map();totals.set(state,players);}if(!players.has(id))players.set(id,incomeTotals(state,id));return players.get(id)!;}};
}
export function encodeStructuredAction(s:GameState,a:RecordedAction,perspective?:string,after?:GameState){
 return encodeActionWithContext(s,a,perspective,after,actionContext(s));
}
/** Share map ordering and each player's before-income across a single immutable batch. */
export function encodeStructuredActions(s:GameState,actions:RecordedAction[],perspective?:string,afterStates?:GameState[]){
 const context=actionContext(s);return actions.map((a,i)=>encodeActionWithContext(s,a,perspective,afterStates?.[i],context));
}
function encodeActionWithContext(s:GameState,a:RecordedAction,perspective:string|undefined,after:GameState|undefined,context:ReturnType<typeof actionContext>){
 const viewer=perspective??('ownerId' in a?a.ownerId:a.playerId),start=s.playerOrder.indexOf(viewer);if(start<0)throw new Error('행동 관점 플레이어 누락');const order=[...s.playerOrder.slice(start),...s.playerOrder.slice(0,start)],{vector,set}=writer(ACTION_FIELDS),r=a as unknown as Record<string,any>;
 set(`type/${a.type}`,1);for(const [field,value] of [['id',r.id??r.boosterId],['cover',r.cover],['track',r.track],['to',r.to??r.structureType],['ship',r.ship]] as const)if(value!==undefined&&value!==null){if(field==='id'&&value.includes(':')){const [ship,id]=value.split(':');set(`ship/${ship}`,1);set(`id/${id}`,1);}else set(`${field}/${value}`,1);}if(r.exchange)set(`exchange/${r.exchange}`,1);if(r.iconId){const icon=s.round.pendingIncome.find(x=>x.id===r.iconId);if(!icon)throw new Error('수입 아이콘 누락');set(`income/${icon.kind}`,1);set('income/amount',icon.amount/20);}set('noTrack',r.track===null);set('accept',r.accept);set('useBrainstone',r.useBrainstone);set('count',(r.count??1)/10);set('option',(r.option??0)/20);set('index',(r.index??0)/10);if(r.academy)set(`academy/${r.academy}`,1);if(r.action)set(`range/${r.action}`,1);for(let i=0;i<3;i++)set(`tokens/${i}`,(r.tokens?.[i]??0)/20);
 const board=context.board;if(r.position){set('hasPosition',1);set('position/q',r.position.q/20);set('position/r',r.position.r/20);}board.forEach((c,i)=>{set(`cell/${i}/target`,!!r.position&&key(c)===key(r.position));set(`cell/${i}/satellite`,r.satellites?.some((x:any)=>key(x)===key(c)));set(`cell/${i}/federationStructure`,r.structureIds?.length?s.structures.some(x=>r.structureIds.includes(x.id)&&key(x.position)===key(c)):false);});
 let cost:Record<string,number>|undefined;
 if(a.type==='BUILD_MINE')cost=previewBuildMine(s,a).cost?.total;
 else if(!['place-initial-structure','RESOLVE_POWER','SELECT_BOOSTER','RESOLVE_INCOME','FINISH_INCOME'].includes(a.type))cost=previewMainAction(s,a as Parameters<typeof previewMainAction>[1]).cost;
 set('costKnown',!!cost);for(const k of Object.keys(scales) as (keyof typeof scales)[])set(`cost/${k}`,(cost?.[k]??0)/scales[k]);
 const next=after??(a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,{...a,holdTurn:true}));
 order.forEach((id,i)=>{const before=s.players.find(p=>p.id===id)!,p=next.players.find(p=>p.id===id)!,ib=context.totals(s,id),ia=context.totals(next,id);for(const k of resources)set(`delta/p${i}/resource/${k}`,(p.resources[k]-before.resources[k])/scales[k]);for(const k of income)set(`delta/p${i}/income/${k}`,(ia[k]-ib[k])/scales[k]);for(const t of TRACKS)set(`delta/p${i}/research/${t}`,(p.research[t]-before.research[t])/5);for(let j=0;j<3;j++)set(`delta/p${i}/power/${j}`,(p.power.bowls[j]-before.power.bowls[j])/20);set(`delta/p${i}/gaiaPower`,(p.gaiaPower-before.gaiaPower)/20);set(`delta/p${i}/formerAvailable`,(p.gaiaformers.available-before.gaiaformers.available)/3);set(`delta/p${i}/formerDiscarded`,(p.gaiaformers.discarded-before.gaiaformers.discarded)/3);set(`delta/p${i}/pendingPower`,((next.action.pendingPower.find(x=>x.playerId===id)?.power??0)-(s.action.pendingPower.find(x=>x.playerId===id)?.power??0))/20);});
 return vector;
}
