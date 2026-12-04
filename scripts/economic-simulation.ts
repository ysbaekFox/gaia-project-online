import {initialPlacementEvaluation} from './initial-placement-planning.ts';
import {federationPlanningValue} from './federation-planning.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import type {Research} from '../src/game/resources.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import {booster} from '../src/game/boosters.ts';
import {structurePower,colonyCounts} from '../src/game/effects.ts';
import {distance} from '../src/map/layouts.ts';
import {key} from '../src/map/hex.ts';
// History is output, not an input to rules: avoid cloning the whole replay for each speculative branch.
const project=(s:GameState,a:GameAction)=>executeGameAction({...s,history:[]},a);
const legalActions=(s:GameState)=>getLegalGameActions({...s,history:[]});
export function incomeTotals(s:GameState,id:string){const p=s.players.find(p=>p.id===id)!;return firstRoundIncome(s,p).reduce((v,x)=>{for(const k of Object.keys(v) as (keyof typeof v)[])v[k]+=x.income[k]??0;return v;},{ore:0,credits:0,knowledge:0,qic:0,charge:0,tokens:0,tokensIII:0,vp:0});}
const weights={ore:5,credits:1.3,knowledge:4,qic:7,charge:1.3,tokens:1,tokensIII:3,vp:6};
function value(s:GameState,id:string){const p=s.players.find(p=>p.id===id)!,inc=incomeTotals(s,id),future=Math.max(0,6-s.round.number);
 const vpWeight=s.round.number<=2?2:6;
 let v=p.resources.vp*vpWeight+federationPlanningValue(s,id);
 const c=colonyCounts(s,id);
 const pass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-01':3*(p.gaiaformers.available+s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length+s.main.gaiaFormers[id]),'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 if(!s.main.passed.includes(id))v+=(pass[s.round.selectedBoosters[id]]??0)*vpWeight;
 const passTech:Record<string,number>={'pass-labs':c.labs*3,'pass-federations':c.federations*3,'pass-types':c.types,'pass-asteroid':c.asteroid*2,'pass-deep':c.deep*3};
 for(const tile of s.main.technologies[id])if(!tile.covered)v+=(passTech[tile.id]??0)*(future+(s.main.passed.includes(id)?0:1))*vpWeight;

 for(const k of ['ore','credits','knowledge','qic'] as const){const cap=k==='qic'?4:8;v+=(Math.min(cap,p.resources[k])+Math.max(0,p.resources[k]-cap)*.3)*weights[k]*(s.round.number===6?.2:s.round.number===5?.6:1);}
 for(const k of Object.keys(inc) as (keyof typeof inc)[])v+=inc[k]*weights[k]*future*1.1;
 v+=p.power.bowls[1]*1.5+p.power.bowls[2]*4+p.power.bowls[0]*.5;
 v+=Math.min(8,p.power.bowls.reduce((n,x)=>n+x,0))*(future*.7+.8);
 v+=Math.min(1,p.research.gaiaProject)*future*1.2+p.gaiaformers.available*future*.5;
 v+=p.research.terraforming*(future*.7+1)+p.research.navigation*(future*.8+1)+p.research.science*1.3+p.research.economy*1.3;
 v+=s.main.explored[id].length*(10+future*5);
 v+=Object.values(p.research).reduce((n,level)=>n+Math.max(0,level-2)*4,0)*6;
 v+=s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length*(future?25:0);
 v+=s.main.federationTokens[id].filter(t=>t.green).length*6;
 v+=s.structures.filter(x=>x.ownerId===id).length*2;
 v+=s.main.technologies[id].filter(t=>!t.covered).length*2;
 if(s.main.technologies[id].some(t=>t.id==='structure-power'&&!t.covered))v+=s.structures.filter(x=>x.ownerId===id&&['academy','planetaryInstitute'].includes(x.type)).length*12;
 for(const slot of s.main.technologySlots.filter(t=>t.advanced&&t.remaining&&t.track&&t.id.startsWith('pass-')))v+=Math.min(4,p.research[slot.track!])*future*3;
 for(const pending of s.main.pending.filter(x=>x.playerId===id))v+=({technology:35+future*5,research:10+future*2,mine:pending.track==='science'?40+future*5:18+future*3,range:14+future*3,gaia:8,'federation-token':50,rescore:48} as Record<string,number>)[pending.kind]??0;
 return v;
}
function boosterValue(s:GameState,id:string,tile:string){
 const b=booster(tile),c=colonyCounts(s,id),p=s.players.find(p=>p.id===id)!;
 let v=0;for(const k of Object.keys(weights) as (keyof typeof weights)[])v+=(b.income[k]??0)*weights[k]*1.8;
 const pass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-01':3*(p.gaiaformers.available+s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length+s.main.gaiaFormers[id]),'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 v+=4*(pass[tile]??0);
 if(s.round.number===1&&b.income.qic)v+=35;
 return v;
}
export function economicSimulation(seed:number,log=false,factions: FactionId[]=['xenos','geodens','terrans','hadsch-hallas'],setupSeed?:string,opening:readonly unknown[]=[]){
 let s=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:4,seed:`economy-${seed}`}),createPlayers(factions),'p1',undefined,setupSeed);
 const initial=structuredClone(s),steps:unknown[]=[];
 for(const raw of opening){const a=raw as GameAction|Parameters<typeof applyInitialPlacement>[1];s=a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,a);steps.push(a);}
 while(currentStep(s)){const st=currentStep(s)!,legal=legalInitialCells(s);
 const ranked=legal.map(cell=>({cell,evaluation:initialPlacementEvaluation(s,st.ownerId,cell)})).sort((a,b)=>b.evaluation.score-a.evaluation.score);
 legal.splice(0,legal.length,...ranked.map(x=>x.cell));
 const action={type:'place-initial-structure' as const,ownerId:st.ownerId,stepIndex:s.placement.index,structureType:st.structureType,position:legal[0]};steps.push(action);s=applyInitialPlacement(s,action);}
 const routeCache=new Map<string,GameAction|undefined>();
 let plan:GameAction[]=[];
 for(let step=0;step<900&&s.round.phase!=='ended';step++){
  let actions=legalActions(s);if(!actions.length)break;
  const id=actions[0].playerId;
  if(s.round.phase==='action'&&!s.main.pending.length&&!s.action.pendingPower.length&&!s.main.postAction){
   const own=s.structures.filter(x=>x.ownerId===id),p=s.players.find(p=>p.id===id)!;
   const used=new Set(s.main.federations.filter(f=>f.ownerId===id).flatMap(f=>f.structures));
   const candidates=own.filter(x=>!used.has(x.id));
   if(candidates.reduce((n,x)=>n+structurePower(s,x),0)>=(p.factionId==='xenos'&&own.some(x=>x.type==='planetaryInstitute')?6:7)){
    const signature=id+':'+[...used].join(',')+':'+own.map(x=>x.id+':'+x.type+':'+structurePower(s,x)).join(',')+':'+p.power.bowls.reduce((n,x)=>n+x,0);let a=routeCache.get(signature);
    if(!routeCache.has(signature)){
     const threshold=p.factionId==='xenos'&&own.some(x=>x.type==='planetaryInstitute')?6:7;
     const groups:typeof own[]=[];
     for(let mask=1;mask<2**candidates.length;mask++){
      const group=candidates.filter((_,i)=>mask&(1<<i));if(group.length>7||group.reduce((n,x)=>n+structurePower(s,x),0)<threshold)continue;
      if(own.some(x=>!group.includes(x)&&group.some(y=>distance(x.position,y.position)<=1)))continue;
      groups.push(group);
     }
     groups.sort((a,b)=>(a.reduce((n,x)=>n+structurePower(s,x),0)-b.reduce((n,x)=>n+structurePower(s,x),0))*1000+a.reduce((n,x)=>n+a.reduce((m,y)=>m+distance(x.position,y.position),0),0)-b.reduce((n,x)=>n+b.reduce((m,y)=>m+distance(x.position,y.position),0),0));
     for(const group of groups.slice(0,20)){
      const route=federationRoute(s,id,group.map(x=>x.id));
      const candidate=route?{type:'FORM_FEDERATION' as const,playerId:id,turn:s.action.turn,revision:s.main.revision,structureIds:group.map(x=>x.id),satellites:route}:undefined;
      if(candidate&&previewGameAction(s,candidate).legal){a=candidate;break;}
     }
     routeCache.set(signature,a);
    }
    if(a){a={...a,turn:s.action.turn,revision:s.main.revision} as GameAction;if(previewGameAction(s,a).legal)actions.push(a);}
   }
  }
  if(plan.length){
   const a={...plan.shift()!,turn:s.action.turn,revision:s.main.revision} as GameAction;
   if(previewGameAction(s,a).legal){steps.push(a);s=executeGameAction(s,a);continue;}plan=[];
  }
  let best=actions[0],bestScore=-Infinity;const beforeValue=value(s,id);
  for(const a of actions){
   let score=0;
   if(a.type==='SELECT_BOOSTER')score=boosterValue(s,id,a.boosterId);
   else if(a.type==='RESOLVE_INCOME')score=value(project(s,a),id)-beforeValue+(s.round.pendingIncome.find(i=>i.id===a.iconId)?.kind==='tokens'?100:0);
   else if(a.type==='FINISH_INCOME')score=0;
   else{
    const next=project(s,a);score=value(next,id)-beforeValue;
    if(a.type==='PASS'){score=-8;if(a.boosterId)score+=boosterValue(s,id,a.boosterId)*.25;}
    if(a.type==='RESOLVE_POWER')score=(next.players.find(p=>p.id===id)!.resources.vp-s.players.find(p=>p.id===id)!.resources.vp)*3+(next.players.find(p=>p.id===id)!.power.bowls[2]-s.players.find(p=>p.id===id)!.power.bowls[2])*4+(next.players.find(p=>p.id===id)!.power.bowls[1]-s.players.find(p=>p.id===id)!.power.bowls[1])*2;
    if(a.type==='RESOLVE_POWER'&&a.accept&&s.round.number<=3)score+=5;
    if(a.type==='CHOOSE_FEDERATION'&&a.id==='vp'&&s.round.number<5)score-=100;
    if(a.type==='FREE_ACTION'){score-=.3;if(score<0)score=-100;if(a.id==='burn'&&s.players.find(p=>p.id===id)!.factionId==='terrans'&&!s.main.federations.some(f=>f.ownerId===id)&&s.players.find(p=>p.id===id)!.power.bowls.reduce((n,x)=>n+x,0)<=8)score=-100;}
    if(a.type==='FREE_ACTION'&&a.id.includes('brainstone'))score=-100;
    if(a.type==='FREE_ACTION'&&a.id==='burn'&&s.players.find(p=>p.id===id)!.power.bowls.reduce((n,x)=>n+x,0)<=5)score=-100;
    if(a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')score+=s.round.number<=3?65:15;
    if(a.type==='PUBLIC_ACTION'&&a.id==='twilight-upgrade')score+=35;
    if(a.type==='PUBLIC_ACTION'&&a.id==='tfmars-gaia'&&s.round.number<6)score+=20;
    if(a.type==='GAIA_PROJECT'&&s.round.number<5)score+=15;
    if(a.type==='BUILD_MINE'&&s.gaiaformersOnBoard.some(f=>f.ownerId===id&&key(f.position)===key(a.position)))score+=35;
    if(a.type==='PUBLIC_ACTION'&&['power-ore','power-credits','twilight-upgrade','rebellion-tech'].includes(a.id))score+=5;
    if(a.type==='UPGRADE'&&a.to==='researchLab'&&!s.main.technologies[id].length)score+=30;
    if(a.type==='UPGRADE'&&a.to==='tradingStation'&&!s.main.technologies[id].length)score+=30;
    if(a.type==='UPGRADE'&&a.to==='planetaryInstitute'&&!s.main.technologies[id].length)score-=100;
    if(a.type==='EXPLORE'&&a.ship==='rebellion'&&s.round.number===1)score+=100;
    if(a.type==='UPGRADE'&&a.to==='researchLab')score+=s.main.technologies[id].length<2?22:2;
    if(a.type==='UPGRADE'&&a.to==='tradingStation'&&incomeTotals(s,id).credits<6)score+=7;
    if(a.type==='UPGRADE'&&a.to==='planetaryInstitute')score+=s.round.number<4?25:8;
    if(a.type==='UPGRADE'&&a.to==='tradingStation'&&!s.structures.some(x=>x.ownerId===id&&['planetaryInstitute','tradingStation'].includes(x.type)))score+=12;
    if(a.type==='BUILD_MINE'&&s.structures.filter(x=>x.ownerId===id&&x.type==='mine').length<4)score+=10;
    if(a.type==='RESEARCH'&&a.track==='terraforming'&&s.players.find(p=>p.id===id)!.research.terraforming<3)score+=5;
    if(a.type==='RESEARCH'&&a.track==='economy'&&s.players.find(p=>p.id===id)!.research.economy<4)score+=7;
    if(a.type==='EXPLORE'&&a.ship==='rebellion')score+=7;
    if(a.type==='EXPLORE'&&a.ship==='twilight'&&s.round.number<=2&&s.main.artifacts.some(x=>['income-knowledge-ore','income-tokens','ore-credits-a','ore-credits-b','knowledge-qic'].includes(x)))score+=25;
    if(a.type==='ARTIFACT'&&s.round.number<=2&&['income-knowledge-ore','income-tokens','ore-credits-a','ore-credits-b','knowledge-qic'].includes(a.id))score+=12;
    if(a.type==='EXPLORE'&&!s.main.explored[id].length&&s.round.number<=3)score+=32;
    if(a.type==='EXPLORE'&&s.round.number<=4)score+=35;
    const researchGoals:Partial<Record<FactionId,keyof Research>>={moweyds:'artificialIntelligence',darkanians:'economy',geodens:'terraforming','hadsch-hallas':'science',nevlas:'science',ambas:'economy'};
    const goalTrack=researchGoals[s.players.find(p=>p.id===id)!.factionId]??'economy';
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track===goalTrack&&s.players.find(p=>p.id===id)!.research[goalTrack]<4&&s.round.number>=3&&s.round.number<=4)score+=12;
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track==='artificialIntelligence'&&s.main.explored[id].includes('rebellion')&&s.players.find(p=>p.id===id)!.resources.qic<3)score+=35;
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track==='artificialIntelligence'&&s.round.number===1&&s.main.explored[id].includes('rebellion')&&s.players.find(p=>p.id===id)!.resources.qic<3&&!s.main.used.includes('rebellion-tech'))score+=70;
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track==='gaiaProject'&&s.round.number<=3&&s.players.find(p=>p.id===id)!.research.gaiaProject===0)score+=25;
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track==='science'&&s.round.number<=3&&s.players.find(p=>p.id===id)!.research.science<4)score+=25;
    if(a.type==='CHOOSE_TECH'){
     const future=6-s.round.number;
     if(a.id==='income-credits'&&future>=3)score+=40;
     if(a.id==='income-ore-power'&&future>=3)score+=20;
     if(a.id==='charge4')score+=future*3;
     if(a.id.startsWith('pass-'))score+=future*8;
     if(a.id==='event-mine'||a.id==='event-trading')score+=future*10;
    }

    const actor=s.players.find(p=>p.id===id)!;
    const federated=new Set(s.main.federations.filter(f=>f.ownerId===id).flatMap(f=>f.structures));
    if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track&&actor.research[a.track]===4&&s.main.federationTokens[id].filter(t=>t.green).length===1&&s.main.technologySlots.some(t=>t.advanced&&t.track===a.track&&t.remaining>0))score-=s.round.number<5?30:0;
    if(a.type==='UPGRADE'&&federated.size&&s.structures.some(x=>x.ownerId===id&&!federated.has(x.id)&&key(x.position)===key(a.position)))score+=6;
    if(a.type==='BUILD_MINE'&&federated.size&&s.structures.some(x=>federated.has(x.id)&&distance(x.position,a.position)<=1))score-=8;
    // Immediate advanced tile rewards and recurring pass rewards are already included in value().
    if(a.type==='CHOOSE_RESEARCH'&&a.track)score+=2;
    if(s.main.federationTokens[id].some(t=>t.green)&&s.main.technologySlots.some(t=>t.advanced&&t.track&&s.players.find(p=>p.id===id)!.research[t.track]>=4&&t.remaining>0)){
     if(a.type==='UPGRADE'&&['researchLab','academy'].includes(a.to))score+=25;
     if(a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')score+=30;
    }

    if(a.type==='RESEARCH'&&s.players.find(p=>p.id===id)!.research[a.track]<4&&s.main.federationTokens[id].some(t=>t.green)&&s.main.technologySlots.some(t=>t.advanced&&t.track===a.track&&t.remaining))score+=5;
   }
   if(a.type==='FREE_ACTION'&&a.id!=='ore-token')score=-1000;
   if(score>bestScore){bestScore=score;best=a;}
  }
  if(s.round.phase==='action'&&!s.main.pending.length&&!s.action.pendingPower.length&&s.main.explored[id].includes('rebellion')&&!s.main.used.includes('rebellion-tech')){
   let frontier=[{state:s,path:[] as GameAction[]}];const seen=new Set<string>();
   for(let depth=0;depth<=6&&frontier.length;depth++){
    const nextFrontier:typeof frontier=[];
    for(const node of frontier){
     const at=node.state, actor=at.players.find(p=>p.id===id)!;
     const target:GameAction={type:'PUBLIC_ACTION',id:'rebellion-tech',playerId:id,turn:at.action.turn,revision:at.main.revision};
     if(node.path.length&&previewGameAction(at,target).legal){const score=value(project(at,target),id)-beforeValue+(s.round.number<=3?65:15)-node.path.length*.2;if(score>bestScore){bestScore=score;best=node.path[0];plan=[...node.path.slice(1),target];}continue;}
     for(const conversion of ['burn','power-qic']){
      if(conversion==='burn'&&actor.power.bowls.reduce((n,x)=>n+x,0)<=5)continue;
      const a:GameAction={type:'FREE_ACTION',id:conversion,playerId:id,turn:at.action.turn,revision:at.main.revision};
      if(!previewGameAction(at,a).legal)continue;
      const state=project(at,a),p=state.players.find(p=>p.id===id)!,signature=JSON.stringify([p.power,p.resources]);
      if(seen.has(signature))continue;seen.add(signature);nextFrontier.push({state,path:[...node.path,a]});
     }
    }
    frontier=nextFrontier;
   }
  }
  if(best.type==='PASS'||(s.round.phase==='action'&&!s.main.pending.length&&!s.action.pendingPower.length&&s.main.explored[id].includes('rebellion')&&!s.main.used.includes('rebellion-tech'))){
   // Evaluate a conversion together with the main action it makes affordable.
   const onlyRebellion=best.type!=='PASS';
   for(const free of actions.filter(a=>a.type==='FREE_ACTION'&&!a.id.includes('brainstone'))){
    let at=s;const conversions:GameAction[]=[];
    for(let n=1;n<=6;n++){
     if(free.type==='FREE_ACTION'&&free.id==='burn'&&at.players.find(p=>p.id===id)!.power.bowls.reduce((n,x)=>n+x,0)<=5)break;
     const convert={...free,turn:at.action.turn,revision:at.main.revision} as GameAction;
     if(!previewGameAction(at,convert).legal)break;
     at=project(at,convert);conversions.push(convert);
     const followups=!onlyRebellion?legalActions(at).filter(a=>!['PASS','FREE_ACTION','END_TURN'].includes(a.type)):[{type:'PUBLIC_ACTION' as const,id:'rebellion-tech',playerId:id,turn:at.action.turn,revision:at.main.revision}].filter(a=>previewGameAction(at,a).legal);
     for(const follow of followups){
      const score=value(project(at,follow),id)-beforeValue-n*.2+(follow.type==='PUBLIC_ACTION'&&follow.id==='rebellion-tech'?(s.round.number<=3?65:15):0);
      if(score>bestScore){bestScore=score;best=conversions[0];plan=[...conversions.slice(1),follow];}
     }
    }
   }
  }
  const committed=executeGameAction(s,best);
  // Keep a playable round-six checkpoint, before the last pass awards end-game points.
  if(committed.round.phase==='ended')return {state:s,replay:{initial,steps}};
  steps.push(best);s=committed;
  if(log&&best.type==='PASS')console.log(seed,'round',s.round.number,'VP',s.players.map(p=>p.resources.vp),'steps',steps.length);
 }
 return {state:s,replay:{initial,steps}};
}
function federationRoute(s:GameState,id:string,ids:string[]){
 const terminals=s.structures.filter(x=>x.ownerId===id&&ids.includes(x.id)).map(x=>x.position);
 const excluded=s.structures.filter(x=>x.ownerId===id&&!ids.includes(x.id)).map(x=>x.position);
 const old=s.main.federations.filter(f=>f.ownerId===id).flatMap(f=>[...f.satellites,...f.stations,...f.structures.map(sid=>s.structures.find(x=>x.id===sid)!.position)]);
 const nodes=getCells(s.map).filter(c=>terminals.some(t=>key(t)===key(c))||(!c.planet&&c.kind!=='Interspace'&&[...old,...excluded].every(x=>distance(x,c)>1)));
 const adj=new Map(nodes.map(c=>[key(c),nodes.filter(n=>distance(n,c)===1)]));let best:typeof nodes|undefined;
 for(const root of nodes){const paths=new Map<string,typeof nodes>([[key(root),[root]]]),queue=[root];for(const at of queue)for(const next of adj.get(key(at))!)if(!paths.has(key(next))){paths.set(key(next),[...paths.get(key(at))!,next]);queue.push(next);}
 if(terminals.some(t=>!paths.has(key(t))))continue;const union=[...new Map(terminals.flatMap(t=>paths.get(key(t))!).map(c=>[key(c),c])).values()].filter(c=>!terminals.some(t=>key(t)===key(c)));if(!best||union.length<best.length)best=union;}
 return best?.map(({q,r})=>({q,r}));
}
