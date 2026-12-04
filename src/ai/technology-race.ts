/** Bounded, resource-backed technology routes. A missing route means unknown, not impossible.
 * Forecasts other seats' main-action opportunities without granting income/free resources.
 * Real MCTS still executes intervening opponents. This is only a competitive prior. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {MainAction,MainRequest} from '../game/main-actions.ts';
import type {Research} from '../game/resources.ts';
import {executeMainAction,getLegalMainActions,canAdvance} from '../game/main-actions.ts';
import {resolvePower} from '../game/power.ts';
import {FEDERATIONS} from '../game/main-state.ts';
import {federationProposals} from './federation-candidates.ts';
import {technologyValue} from './expert-strategy.ts';

type Track=keyof Research;
export interface TechRoute {playerId:string;tileId:string;value:number;turns:number;first:GameAction;actions:string[];shared:{id:string;step:number}[]}
export interface TechRace {routes:TechRoute[];rivals:TechRoute[];bounded:true}
const cache=new WeakMap<GameState,Map<string,TechRoute[]>>();
const MAX_NODES=12,MAX_TURNS=2,MAX_CHOICES=3;
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const hasTile=(s:GameState,id:string,tile:string)=>s.main.technologies[id].some(t=>t.id===tile);
const green=(s:GameState,id:string)=>s.main.federationTokens[id].some(t=>t.green);
const tokenId=(id:string)=>id.includes(':')?id.split(':')[1]:id;
const label=(a:GameAction)=>`${a.type}${'id' in a?':'+a.id:'track' in a?':'+a.track:'to' in a?':'+a.to:''}`;
const scarceTokens=(s:GameState,actions:string[],step:number)=>actions.flatMap(a=>{
 const prefix='CHOOSE_FEDERATION:';if(!a.startsWith(prefix))return [];
 const id=a.slice(prefix.length);return s.main.federationSupply[id]===1?[{id:`federation:${id}`,step}]:[];
});
export function sameRaceAction(a:GameAction,b:GameAction){
 const key=(x:GameAction)=>JSON.stringify([x.type,'id' in x?x.id:null,'track' in x?x.track:null,'to' in x?x.to:null,'position' in x?[x.position?.q,x.position?.r]:null,'academy' in x?x.academy:null,'cover' in x?x.cover:null,'structureIds' in x?[...x.structureIds].sort():null,'satellites' in x?x.satellites.map(c=>`${c.q},${c.r}`).sort():null,'useBrainstone' in x?x.useBrainstone??null:null,'tokens' in x?x.tokens??null:null]);
 return key(a)===key(b);
}
function mainView(s:GameState,id:string):GameState{
 return {...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}};
}
function requests(s:GameState,id:string,track:Track):MainAction[]{
 const p=player(s,id),raw:MainRequest[]=[];
 // Do not go to level 5 to qualify for a tile: level 4 suffices and 5 spends a green token.
 if(p.research[track]<4&&canAdvance(s,p,track)&&p.resources.knowledge>=4)raw.push({type:'RESEARCH',track});
 for(const name of s.map.rulesMode==='base'?['qic-tech']:['rebellion-tech','twilight-upgrade','rebellion-upgrade','eclipse-research'])raw.push({type:'PUBLIC_ACTION',id:name});
 for(const x of s.structures.filter(x=>x.ownerId===id&&!x.shared&&!x.lost)){
  if(x.type==='mine')raw.push({type:'UPGRADE',position:x.position,to:'tradingStation'});
  if(x.type==='tradingStation')raw.push({type:'UPGRADE',position:x.position,to:'researchLab'},...(p.factionId==='bescods'?(['knowledge','qic'] as const).map(academy=>({type:'UPGRADE' as const,position:x.position,to:'academy' as const,academy})):[]));
  if(x.type==='researchLab'&&p.factionId!=='bescods')for(const academy of ['knowledge','qic'] as const)raw.push({type:'UPGRADE',position:x.position,to:'academy',academy});
 }
 const base={playerId:id,turn:s.action.turn,revision:s.main.revision};
 const out=raw.map(a=>({...a,...base}));
 if(!green(s,id))out.push(...federationProposals(s,id,{maxGroups:3,maxSubsets:4,maxRoots:4,maxRoutes:1},()=>{}).actions as MainAction[]);
 return out;
}
interface Step {state:GameState;first?:GameAction;actions:string[]}
function resolve(s:GameState,id:string,track:Track,tile:string,first?:GameAction):Step[]{
 let queue:Step[]=[{state:s,first,actions:[]}],done:Step[]=[];
 for(let depth=0;queue.length&&depth<12;depth++){
  const next:Step[]=[];
  for(const entry of queue){
   const state=entry.state;
   if(hasTile(state,id,tile)){done.push(entry);continue;}
   if(!state.main.pending.length){
    if(!state.action.pendingPower.length){done.push(entry);continue;}
    const offer=state.action.pendingPower[0];
    // No speculative opponent charging. Decline in this isolated route forecast.
    next.push({...entry,state:resolvePower(state,{type:'RESOLVE_POWER',playerId:offer.playerId,turn:state.action.turn,revision:state.main.revision,accept:false})});continue;
   }
   if(state.main.pending[0].playerId!==id)continue;
   let choices=getLegalMainActions(state,id);
   const kind=state.main.pending[0].kind;
   if(kind==='technology'){
    const winning=choices.filter(a=>a.type==='CHOOSE_TECH'&&a.id===tile);
    choices=winning.length?winning:choices.filter(a=>{
     if(a.type!=='CHOOSE_TECH')return false;
     const t=state.main.technologySlots.find(t=>t.id===a.id)!;
     return !t.advanced&&(!t.track||t.track===track||player(state,id).research[track]>=4);
    }).sort((a,b)=>technologyValue(state,id,'id' in b?b.id:'')-technologyValue(state,id,'id' in a?a.id:''));
   }else if(kind==='research')choices=choices.filter(a=>a.type==='CHOOSE_RESEARCH'&&(player(state,id).research[track]<4?a.track===track:a.track===null));
   else if(kind==='federation-token')choices=choices.filter(a=>a.type==='CHOOSE_FEDERATION'&&FEDERATIONS[tokenId(a.id)]?.green!==false).sort((a,b)=>{
    const value=(a:MainAction)=>{const f=FEDERATIONS['id' in a?tokenId(a.id):''];return ('id' in a&&tokenId(a.id)==='gold-tech'?30:0)+(f?.qic??0)*3+(f?.knowledge??0)*2+(f?.ore??0)+(f?.credits??0)*.3;};return value(b)-value(a);
   });
   else if(kind==='charge')choices=choices.slice(0,1);
   else if(kind==='mine'&&state.main.pending[0].track)choices=choices.filter(a=>a.type==='CHOOSE_MINE'); // Fleet upgrade target.
   else continue; // Targeted forecast deliberately omits mine/gaia/artifact chains.
   for(const a of choices.slice(0,MAX_CHOICES)){
    try{next.push({state:executeMainAction(state,a),first:entry.first??a,actions:[...entry.actions,label(a)]});}catch{/* A forecast never relaxes engine legality. */}
   }
  }
  queue=next.slice(0,MAX_NODES);
 }
 return done;
}
export function technologyRoutes(s:GameState,id:string,track:Track):TechRoute[]{
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}
 const key=`${id}:${track}`;const saved=entries.get(key);if(saved)return saved;
 const routes:TechRoute[]=[];entries.set(key,routes);
 const tile=s.main.technologySlots.find(t=>t.advanced&&t.track===track&&t.remaining>0);
 const p=player(s,id),pending=s.main.pending[0]?.playerId===id;
 if(!tile||hasTile(s,id,tile.id)||s.main.passed.includes(id)||s.round.phase!=='action'||p.research[track]<(pending?2:3))return routes;
 const start=mainView(s,id);
 if(pending)start.main.pending=s.main.pending;
 let frontier=resolve(start,id,track,tile.id).map(x=>({...x,turns:0,shared:scarceTokens(start,x.actions,0)}));
 let expanded=0;
 for(let turn=0;turn<=MAX_TURNS&&frontier.length;turn++){
  const next:typeof frontier=[];
  for(const node of frontier){
   if(hasTile(node.state,id,tile.id)&&node.first){routes.push({playerId:id,tileId:tile.id,value:technologyValue(node.state,id,tile.id),turns:node.turns,first:node.first,actions:node.actions,shared:node.shared});continue;}
   if(turn===MAX_TURNS||expanded++>=MAX_NODES)continue;
   const view=mainView(node.state,id);
   for(const a of requests(view,id,track)){
    let after:GameState;try{after=executeMainAction(view,a);}catch{continue;}
    const shared=a.type==='PUBLIC_ACTION'?[...node.shared,{id:a.id,step:turn+1}]:node.shared;
    for(const end of resolve(after,id,track,tile.id,node.first??a))next.push({...end,turns:turn+1,shared:[...shared,...scarceTokens(view,end.actions,turn+1)],actions:[...node.actions,label(a),...end.actions]});
   }
  }
  // Preserve different first actions/shared resources. Do not let basic tile variants fill the beam.
  const seen=new Set<string>();
  frontier=next.sort((a,b)=>Number(hasTile(b.state,id,tile.id))-Number(hasTile(a.state,id,tile.id))||player(b.state,id).research[track]-player(a.state,id).research[track]||Number(green(b.state,id))-Number(green(a.state,id))).filter(n=>{
   const p=player(n.state,id);const k=JSON.stringify([n.actions[0],n.shared,p.research[track],p.resources,n.state.main.technologies[id],n.state.structures.filter(x=>x.ownerId===id).map(x=>[x.id,x.type])]);
   if(seen.has(k))return false;seen.add(k);return true;
  }).slice(0,MAX_NODES);
 }
 return routes;
}
/** Ordered main-action slots, not wall-clock time. Current mandatory choices use slot zero. */
export function raceTime(s:GameState,id:string,step:number){
 const order=s.playerOrder.filter(id=>!s.main.passed.includes(id));
 const current=order.indexOf(s.action.currentPlayerId),at=order.indexOf(id);
 if(at<0)return Infinity;
 let offset=(at-Math.max(0,current)+order.length)%order.length;
 if(step===0)return id===s.action.currentPlayerId?0:offset;
 if(offset===0&&(s.main.postAction||s.main.pending.some(p=>p.playerId===id)))offset=order.length;
 return offset+(step-1)*order.length;
}
export function technologyRace(s:GameState,id:string,track:Track):TechRace{
 return {routes:technologyRoutes(s,id,track),rivals:s.players.filter(p=>p.id!==id).flatMap(p=>technologyRoutes(s,p.id,track)),bounded:true};
}
/** Shared actions consumed earlier invalidate that route, before comparing tile arrival. */
export function routeWins(s:GameState,route:TechRoute,rivals:TechRoute[]){
 for(const rival of rivals){
  let firstConflict=Infinity,ownBlocked=false;
  for(const use of route.shared)for(const other of rival.shared)if(use.id===other.id){
   const ownTime=raceTime(s,route.playerId,use.step),otherTime=raceTime(s,rival.playerId,other.step);
   if(Math.min(ownTime,otherTime)<firstConflict){firstConflict=Math.min(ownTime,otherTime);ownBlocked=otherTime<ownTime;}
  }
  // The first consumed shared action breaks the other route; later conflicts cannot revive it.
  if(firstConflict<Infinity&&!ownBlocked)continue;
  if(ownBlocked||raceTime(s,rival.playerId,rival.turns)<raceTime(s,route.playerId,route.turns))return false;
 }
 return true;
}
