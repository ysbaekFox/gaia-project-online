import {mapTargets} from '../src/ui/map-targets.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {previewMainAction,getLegalMainActions,PUBLIC_SPACES} from '../src/game/main-actions.ts';
import type {MainRequest,MainAction} from '../src/game/main-actions.ts';
import {getLegalActions} from '../src/game/build-mine.ts';
import {TRACKS,SHIPS,ARTIFACTS} from '../src/game/main-state.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import {key} from '../src/map/hex.ts';
import {distance} from '../src/map/layouts.ts';
import {finishRoundOne} from './round-helpers.ts';
function initial(s:GameState):GameState {while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}return s;}
function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2):GameState {
 let s=initial(createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:`main-${mode}-${count}`}),createPlayers(['terrans','xenos','ambas','nevlas'].slice(0,count) as ('terrans'|'xenos'|'ambas'|'nevlas')[]),'p1'));s=finishRoundOne(s);
 for(const p of s.players){p.resources={ore:15,credits:30,knowledge:15,qic:30,vp:40};p.power.bowls=[12,12,12];p.gaiaformers.available=3;p.research.gaiaProject=4;p.research.navigation=4;}
 return s;
}
function request(s:GameState,a:MainRequest):MainAction{return {...a,playerId:s.main.pending[0]?.playerId??s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision};}
function act(s:GameState,a:MainRequest):GameState{return executeGameAction(s,request(s,a));}
function rejected(s:GameState,a:MainAction){const before=JSON.stringify(s);assert.equal(previewMainAction(s,a).legal,false);assert.throws(()=>executeGameAction(s,a));assert.equal(JSON.stringify(s),before);}
function drain(s:GameState):GameState {for(let i=0;s.main.pending.length||s.action.pendingPower.length;i++){assert.ok(i<50);const options=getLegalGameActions(s);assert.ok(options.length,`stuck ${JSON.stringify(s.main.pending)}`);const a=options.find(a=>a.type==='GAIA_RETURN'&&!a.exchange)??options[0];const next=executeGameAction(s,a);assert.deepEqual(executeGameAction(JSON.parse(JSON.stringify(s)),JSON.parse(JSON.stringify(a))),next);s=next;}return s;}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const){
 test(`${mode}/${count}: query, execute, reject all common families and deterministic replay`,()=>{
  const original=fixture(mode,count);
  const detached=getLegalMainActions(original).find(a=>a.type==='UPGRADE')!;const untouched=JSON.stringify(original);detached.position.q+=1000;assert.equal(JSON.stringify(original),untouched,'query results do not expose state positions');
  const list=getLegalMainActions(original);assert.ok(list.some(a=>a.type==='RESEARCH'));assert.ok(list.some(a=>a.type==='UPGRADE'));assert.ok(list.some(a=>a.type==='GAIA_PROJECT'));assert.ok(list.some(a=>a.type==='PUBLIC_ACTION'));assert.ok(list.some(a=>a.type==='PASS'));
  for(const type of ['RESEARCH','UPGRADE','GAIA_PROJECT','PUBLIC_ACTION','FREE_ACTION','PASS'] as const){const a=list.find(a=>a.type===type)!;const before=JSON.stringify(original);const next=executeGameAction(original,a);assert.equal(JSON.stringify(original),before);assert.deepEqual(executeGameAction(JSON.parse(before),JSON.parse(JSON.stringify(a))),next);rejected(original,{...a,playerId:'missing'});rejected(original,{...a,turn:-1});rejected(next,a);}
  const denied=structuredClone(original);denied.players[0].resources.knowledge=0;rejected(denied,request(denied,{type:'RESEARCH',track:'science'}));
  denied.players[0].gaiaformers.available=0;rejected(denied,request(denied,{type:'GAIA_PROJECT',position:getCells(denied.map).find(c=>c.planet==='transdim')!}));
  const position=original.structures.find(x=>x.ownerId==='p1')!.position;rejected(original,request(original,{type:'UPGRADE',position,to:'academy',academy:'knowledge'}));
  let special=structuredClone(original);special.round.selectedBoosters.p1='base-04';special=act(special,{type:'SPECIAL_ACTION',id:'booster-terraform'});assert.equal(special.action.currentPlayerId,'p1');assert.equal(special.main.pending[0].kind,'mine');assert.ok(getLegalMainActions(special).some(a=>a.type==='CHOOSE_MINE'));special=drain(special);special.action.currentPlayerId='p1';rejected(special,request(special,{type:'SPECIAL_ACTION',id:'booster-terraform'}));
 });
 test(`${mode}/${count}: upgrade -> technology -> research -> passive response -> next player`,()=>{
  let s=fixture(mode,count);const mine=s.structures.find(x=>x.ownerId==='p1')!;mine.type='tradingStation';s.players[0].supply.tradingStation--;
  // Put an opponent's mine beside the upgrade to force a passive-power response.
  const near=getCells(s.map).find(c=>distance(c,mine.position)===1)!;s.structures.find(x=>x.ownerId==='p2')!.position={q:near.q,r:near.r};
  s=act(s,{type:'UPGRADE',position:mine.position,to:'researchLab'});assert.equal(s.action.currentPlayerId,'p1');assert.equal(s.main.pending[0].kind,'technology');assert.ok(s.action.pendingPower.length);
  rejected(s,request(s,{type:'RESEARCH',track:'science'}));assert.equal(getLegalActions(s).length,0);
  s.main.technologySlots.find(t=>t.id==='vp7')!.track='science';
  const scienceBefore=s.players[0].research.science;
  const a=getLegalMainActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id==='vp7')!;assert.ok(a);s=executeGameAction(s,a);assert.equal(s.players[0].research.science,scienceBefore+1);assert.equal(s.main.pending.length,0);assert.equal(s.action.currentPlayerId,'p1');
  s=drain(s);assert.equal(s.action.currentPlayerId,'p2');assert.equal(s.action.turn,1);
 });
 test(`${mode}/${count}: all pass -> round 2 income -> Gaia conversion -> first action; round 6 terminates`,()=>{
  let s=fixture(mode,count);const gaiaAction=getLegalMainActions(s).find(a=>a.type==='GAIA_PROJECT')!;assert.ok(gaiaAction);s=executeGameAction(s,gaiaAction);const project=s.gaiaformersOnBoard[0];
  const first=s.action.currentPlayerId;
  while(s.round.phase==='action'){const a=getLegalMainActions(s).find(a=>a.type==='PASS')!;assert.ok(a);s=executeGameAction(s,a);}
  assert.equal(s.round.number,2);assert.equal(s.round.phase,'income');assert.equal(s.firstPlayerId,first);assert.equal(s.planetOverrides.some(x=>key(x.position)===key(project.position)),false);
  s=finishRoundOne(s);assert.equal(s.round.phase,'action');assert.equal(s.action.currentPlayerId,first);assert.ok(s.planetOverrides.some(x=>key(x.position)===key(project.position)&&x.planet==='gaia'));assert.equal(s.players[0].gaiaPower,0);assert.equal(s.gaiaformersOnBoard.length,1);
  const research=getLegalMainActions(s).find(a=>a.type==='RESEARCH')!;assert.ok(research);s=executeGameAction(s,research);
  s.round.number=6;while(s.round.phase==='action')s=act(s,{type:'PASS'});assert.equal(s.round.phase,'ended');assert.equal(s.round.number,6);assert.equal(getLegalGameActions(s).length,0);assert.equal(Object.keys(s.main.finalScores).length,count);
 });
 if(mode==='lost-fleet')test(`lost-fleet/${count}: explore, artifacts, ship actions, access and global-use rejection`,()=>{
  const original=fixture(mode,count);for(const ship of SHIPS.filter(ship=>count!==2||ship!=='rebellion')){const a=request(original,{type:'EXPLORE',ship});assert.equal(previewMainAction(original,a).legal,true,ship);let s=executeGameAction(original,a);assert.ok(s.main.explored.p1.includes(ship));s.action.currentPlayerId='p1';rejected(s,request(s,{type:'EXPLORE',ship}));}
  for(const artifact of ARTIFACTS){let s=structuredClone(original);s.main.explored.p1=['twilight'];s.main.artifacts=[artifact];s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];s=act(s,{type:'ARTIFACT',id:artifact});assert.ok(s.main.ownedArtifacts.p1.includes(artifact));s=drain(s);s.action.currentPlayerId='p1';rejected(s,request(s,{type:'ARTIFACT',id:artifact}));}
  for(const space of PUBLIC_SPACES.filter(x=>x.ship&&(count!==2||x.ship!=='rebellion'))){
   let s=structuredClone(original);rejected(s,request(s,{type:'PUBLIC_ACTION',id:space.id}));s.main.explored.p1=[space.ship!];s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];
   if(space.effect==='lab')s.structures.find(x=>x.ownerId==='p1')!.type='tradingStation';
   const a=request(s,{type:'PUBLIC_ACTION',id:space.id});assert.equal(previewMainAction(s,a).legal,true,`${space.id}: ${previewMainAction(s,a).reason}`);s=executeGameAction(s,a);s=drain(s);s.action.currentPlayerId='p1';rejected(s,request(s,{type:'PUBLIC_ACTION',id:space.id}));
  }
 });
}
test('advanced technology consumes a green token separately from level five; caps and covered income',()=>{
 let s=fixture();s.players[0].research.science=4;s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];s.main.technologies.p1=[{id:'income-credits',covered:false}];s.main.technologySlots.push({id:'event-mine',advanced:true,track:'science',remaining:1});s.main.pending=[{playerId:'p1',kind:'technology'}];
 s=act(s,{type:'CHOOSE_TECH',id:'event-mine',cover:'income-credits'});assert.equal(s.main.federationTokens.p1[0].green,false);assert.equal(s.main.technologies.p1[0].covered,true);assert.ok(!firstRoundIncome(s,s.players[0]).some(x=>x.id==='income-credits'));rejected(s,request(s,{type:'CHOOSE_RESEARCH',track:'science'}));
 s.main.federationTokens.p1.push({id:'knowledge',green:true,source:'federation'});s=act(s,{type:'CHOOSE_RESEARCH',track:'science'});assert.equal(s.players[0].research.science,5);assert.equal(s.main.federationTokens.p1[1].green,false);assert.equal(s.players[0].resources.knowledge,15);
 s.action.currentPlayerId='p2';s.players[1].research.science=4;s.main.federationTokens.p2=[{id:'ore',green:true,source:'federation'}];rejected(s,request(s,{type:'RESEARCH',track:'science'}));
});
test('public free terraforming still pays mine cost, no legal continuation rejects atomically',()=>{
 let s=fixture();s.players[0].resources.ore=0;s.players[0].resources.credits=0;rejected(s,request(s,{type:'PUBLIC_ACTION',id:'power-terraform2'}));
 s=fixture();s=act(s,{type:'PUBLIC_ACTION',id:'power-terraform2'});const a=getLegalMainActions(s).find(a=>a.type==='CHOOSE_MINE')!;const before=structuredClone(s.players[0].resources);s=executeGameAction(s,a);assert.ok(s.players[0].resources.ore<=before.ore-1);assert.equal(s.players[0].resources.credits,before.credits-2);
});
test('six-round unmodified setup flow for every mode and count preserves deterministic incomes',()=>{
 for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const){let s=initial(createGameSetup({rulesMode:mode,playerCount:count,seed:'full-six-rounds'}));for(let i=0;s.round.phase!=='ended';i++){assert.ok(i<500);const a=s.round.phase==='action'?getLegalMainActions(s).find(a=>a.type==='PASS'):getLegalGameActions(s)[0];assert.ok(a);const next=executeGameAction(s,a);assert.deepEqual(executeGameAction(JSON.parse(JSON.stringify(s)),a),next);s=next;}assert.equal(s.round.number,6);}
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: connected federation, token selection, illegal path and minimal satellites`,()=>{
 let s=fixture(mode,count);const planets=getCells(s.map).filter(c=>c.planet);let triple:typeof planets=[];
 outer:for(const a of planets)for(const b of planets.filter(b=>distance(a,b)===1))for(const c of planets.filter(c=>key(c)!==key(a)&&distance(b,c)===1)){triple=[a,b,c];break outer;}
 assert.equal(triple.length,3);
 s.structures=triple.map((position,i)=>({id:`fed-${i}`,ownerId:'p1',type:i===0?'planetaryInstitute':'tradingStation',position:{q:position.q,r:position.r}}));
 const req=request(s,{type:'FORM_FEDERATION',structureIds:s.structures.map(x=>x.id),satellites:[]});assert.equal(previewMainAction(s,req).legal,true,previewMainAction(s,req).reason);assert.ok(getLegalMainActions(s).some(a=>a.type==='FORM_FEDERATION'));
 rejected(s,{...req,structureIds:['fed-0']});rejected(s,{...req,satellites:[triple[0]]});rejected(s,{...req,structureIds:['fed-0','fed-0','fed-2']});
 s=executeGameAction(s,req);assert.equal(s.action.currentPlayerId,'p1');assert.equal(s.main.pending[0].kind,'federation-token');s=act(s,{type:'CHOOSE_FEDERATION',id:'ore'});assert.equal(s.main.federationTokens.p1[0].id,'ore');assert.equal(s.action.currentPlayerId,'p2');s.action.currentPlayerId='p1';rejected(s,request(s,{type:'FORM_FEDERATION',structureIds:s.structures.map(x=>x.id),satellites:[]}));
 // Three colonies connected by a single empty space; the satellite is indispensable.
 s=fixture(mode,count);const cells=getCells(s.map);const center=cells.find(c=>!c.planet&&cells.filter(p=>distance(p,c)===1).length===6)!;
 const around=cells.filter(c=>distance(c,center)===1);let selected:typeof around=[];
 ring:for(const a of around)for(const b of around.filter(c=>distance(c,a)===2))for(const c of around.filter(c=>distance(c,a)===2&&distance(c,b)===2)){selected=[a,b,c];break ring;}
 s.structures=selected.map((position,i)=>({id:`path-${i}`,ownerId:'p1',type:i===0?'planetaryInstitute':'tradingStation',position:{q:position.q,r:position.r}}));
 for(const position of selected)if(!position.planet)s.planetOverrides.push({position,planet:'gaia'});
 const path=request(s,{type:'FORM_FEDERATION',structureIds:s.structures.map(x=>x.id),satellites:[{q:center.q,r:center.r}]});assert.equal(previewMainAction(s,path).legal,true,previewMainAction(s,path).reason);assert.deepEqual(getLegalGameActions(s,'p1',[path]),[path]);
 const before=s.players[0].power.bowls.reduce((a,b)=>a+b);const next=executeGameAction(s,path);assert.equal(next.players[0].power.bowls.reduce((a,b)=>a+b),before-1);
 rejected(s,{...path,satellites:[]});
 const extra=cells.find(c=>!c.planet&&distance(c,center!)===1&&!selected.some(x=>key(x)===key(c)));if(extra)rejected(s,{...path,satellites:[...path.satellites,extra]});
});
test('post-action free exchange holds the turn until END_TURN, including passive responses',()=>{
 let s=fixture();const a=request(s,{type:'PUBLIC_ACTION',id:'power-ore'});s=executeGameAction(s,{...a,holdTurn:true});assert.equal(s.main.postAction,true);assert.equal(s.action.currentPlayerId,'p1');rejected(s,request(s,{type:'RESEARCH',track:'science'}));
 s=act(s,{type:'FREE_ACTION',id:'ore-credit'});assert.equal(s.action.currentPlayerId,'p1');s=act(s,{type:'END_TURN'});assert.equal(s.action.currentPlayerId,'p2');assert.equal(s.main.postAction,false);
});
test('Terrans and Itars Gaia choices precede return; technical rewards preserve pending owner',()=>{
 let s=fixture();s.round.phase='gaia';s.players[0].gaiaPower=6;s.structures.push({id:'pi',ownerId:'p1',type:'planetaryInstitute',position:{q:0,r:0}});s.main.pending=[{playerId:'p1',kind:'gaia-return'}];s=act(s,{type:'GAIA_RETURN',exchange:'ore'});assert.equal(s.players[0].gaiaPower,3);assert.equal(s.round.phase,'gaia');s=act(s,{type:'GAIA_RETURN'});assert.equal(s.round.phase,'action');assert.equal(s.players[0].gaiaPower,0);
 s=fixture();s.players[0].factionId='itars';s.round.phase='gaia';s.players[0].gaiaPower=8;s.structures.push({id:'pi',ownerId:'p1',type:'planetaryInstitute',position:{q:0,r:0}});s.main.pending=[{playerId:'p1',kind:'gaia-return'}];s=act(s,{type:'GAIA_RETURN',exchange:'technology'});assert.equal(s.players[0].gaiaPower,4);assert.equal(s.main.pending[0].kind,'technology');const tech=getLegalMainActions(s).find(a=>a.type==='CHOOSE_TECH'&&!s.main.technologySlots.find(t=>t.id===a.id)?.track)!;s=executeGameAction(s,tech);assert.equal(s.main.pending[0].kind,'research');s=act(s,{type:'CHOOSE_RESEARCH',track:null});assert.equal(s.main.pending[0].kind,'gaia-return');s=act(s,{type:'GAIA_RETURN'});assert.equal(s.round.phase,'action');
});
test('research and exploration charging offers every Brainstone outcome without advancing turn',()=>{
 let s=fixture();s.players[0].factionId='taklons';s.players[0].power={bowls:[0,4,0],brainstone:1};s.players[0].research.science=2;s=act(s,{type:'RESEARCH',track:'science'});assert.equal(s.main.pending[0].kind,'charge');assert.equal(s.action.currentPlayerId,'p1');const choices=getLegalMainActions(s);assert.ok(choices.length>1);s=executeGameAction(s,choices[0]);assert.equal(s.action.currentPlayerId,'p2');
});
test('bonus mine followed by technology research keeps the UI turn open until all choices finish',()=>{
 let s=fixture('lost-fleet');s.main.pending=[{playerId:'p1',kind:'technology'}];s.main.holdTurn=true;s.main.technologySlots.push({id:'lf-mine',remaining:2});
 s=act(s,{type:'CHOOSE_TECH',id:'lf-mine'});assert.equal(s.main.pending[0].kind,'mine');assert.equal(s.main.pending[1].kind,'research');const target=getLegalMainActions(s).find(a=>a.type==='CHOOSE_MINE')!;s=executeGameAction(s,target);assert.equal(s.main.postAction,false);assert.equal(s.main.pending[0].kind,'research');s=act(s,{type:'CHOOSE_RESEARCH',track:null});s=drain(s);assert.equal(s.main.postAction,true);assert.equal(s.action.currentPlayerId,'p1');s=act(s,{type:'END_TURN'});assert.equal(s.action.currentPlayerId,'p2');
});
test('Itars technology can build during Gaia, with passive responses before the first main action',()=>{
 let s=fixture('lost-fleet');s.players[0].factionId='itars';s.round.phase='gaia';s.main.pending=[{playerId:'p1',kind:'technology'}];s.main.technologySlots.push({id:'lf-mine',remaining:2});s=act(s,{type:'CHOOSE_TECH',id:'lf-mine'});const mine=getLegalMainActions(s).find(a=>a.type==='CHOOSE_MINE')!;assert.ok(mine);s=executeGameAction(s,mine);s=drain(s);assert.equal(s.round.phase,'action');assert.equal(s.action.currentPlayerId,s.firstPlayerId);
});
test('faction specials: ownership, institute gate, once-per-round and repeatable Firaks',()=>{
 for(const id of ['ambas','firaks','moweyds','ivits','bescods','space-giants','gleens','tinkeroids'] as const){let s=fixture('lost-fleet');const p=s.players[0];p.factionId=id;s.structures.push({id:'institute',ownerId:'p1',type:'planetaryInstitute',position:s.structures.find(x=>x.ownerId==='p1')!.position});
  if(id==='firaks')s.structures.find(x=>x.ownerId==='p1'&&x.id!=='institute')!.type='researchLab';
  if(id==='tinkeroids')s.main.tinkerSelected.p1='qic';
  const a=getLegalMainActions(s).find(a=>a.type==='SPECIAL_ACTION'&&a.id===id);assert.ok(a,id);s=executeGameAction(s,a);s=drain(s);s.action.currentPlayerId='p1';
  if(id!=='firaks')rejected(s,{...a,turn:s.action.turn,revision:s.main.revision});else {const lab=s.structures.find(x=>x.ownerId==='p1'&&x.id!=='institute')!;lab.type='researchLab';assert.ok(getLegalMainActions(s).some(a=>a.type==='SPECIAL_ACTION'&&a.id==='firaks'));}
 }
});
test('Gleens institute token, Space Giants institute technology, and Bescods upgrade route',()=>{
 for(const faction of ['gleens','space-giants','bescods'] as const){let s=fixture('lost-fleet');s.players[0].factionId=faction;const x=s.structures.find(x=>x.ownerId==='p1')!;x.type=faction==='bescods'?'researchLab':'tradingStation';s=act(s,{type:'UPGRADE',position:x.position,to:'planetaryInstitute'});if(faction==='gleens')assert.equal(s.main.federationTokens.p1[0].id,'gleens');if(faction==='space-giants')assert.equal(s.main.pending[0].kind,'technology');if(faction==='bescods')assert.equal(s.main.pending.length,0);}
});
test('free actions apply faction power values and distinguish spending, burning and Gaia transfers',()=>{
 let s=fixture('lost-fleet');s.players[0].factionId='nevlas';s.structures.push({id:'pi',ownerId:'p1',type:'planetaryInstitute',position:{q:0,r:0}});s.players[0].power.bowls=[0,0,2];s=act(s,{type:'FREE_ACTION',id:'power-ore'});assert.deepEqual(s.players[0].power.bowls,[2,0,0]);assert.equal(s.action.currentPlayerId,'p1');
 s=fixture('lost-fleet');s.players[0].factionId='itars';s=act(s,{type:'FREE_ACTION',id:'burn'});assert.equal(s.players[0].gaiaPower,1);
 s=fixture('lost-fleet');s.players[0].factionId='xenos';s=act(s,{type:'FREE_ACTION',id:'xenos-token'});assert.equal(s.players[0].power.bowls[2],13);s.map.rulesMode='base';rejected(s,request(s,{type:'FREE_ACTION',id:'xenos-token'}));
 s=fixture();s.players[0].factionId='taklons';s.players[0].power={bowls:[0,0,4],brainstone:2};const q=request(s,{type:'FREE_ACTION',id:'power-qic'});const regular=executeGameAction(s,{...q,useBrainstone:false}),brain=executeGameAction(s,{...q,useBrainstone:true});assert.equal(regular.players[0].power.brainstone,2);assert.deepEqual(brain.players[0].power,{bowls:[1,0,3],brainstone:0});
});
test('navigation five requires existing green token, lost planet has no mine supply/income and cannot upgrade',()=>{
 let s=fixture();const p=s.players[0];p.supply.mine=0;p.research.navigation=4;s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];const incomeBefore=firstRoundIncome(s,p).find(x=>x.id==='mines')?.income.ore;
 s=act(s,{type:'RESEARCH',track:'navigation'});assert.equal(s.main.pending[0].kind,'lost-planet');const target=getLegalMainActions(s).find(a=>a.type==='CHOOSE_LOST_PLANET')!;assert.ok(target);s=executeGameAction(s,target);assert.equal(s.players[0].supply.mine,0);assert.equal(firstRoundIncome(s,s.players[0]).find(x=>x.id==='mines')?.income.ore,incomeBefore);s=drain(s);s.action.currentPlayerId='p1';rejected(s,request(s,{type:'UPGRADE',position:target.position,to:'tradingStation'}));
});
test('expansion economy overlay income is current-level only; Gaia return does not replay income',()=>{
 const s=fixture('lost-fleet'),p=s.players[0];p.research.economy=4;p.research.science=3;s.main.economySide='B';assert.deepEqual(firstRoundIncome(s,p).find(x=>x.id==='economy')?.income,{ore:2,credits:4,vp:1});assert.deepEqual(firstRoundIncome(s,p).find(x=>x.id==='science')?.income,{knowledge:3});p.research.economy=5;p.research.science=5;assert.equal(firstRoundIncome(s,p).some(x=>x.id==='economy'||x.id==='science'),false);
});
test('full random setup chooses asteroid objective before board generation and respects two-player minimum',()=>{
 let checked=0;for(let seed=0;seed<20;seed++){const s=createGameSetup({rulesMode:'lost-fleet',playerCount:2,seed:`objective-${seed}`});if(s.main.finalScoring.includes('asteroid')){assert.ok(getCells(s.map).filter(c=>c.planet==='asteroid').length>=6);assert.equal(s.map.mostAsteroids,true);checked++;}}assert.ok(checked>0);
});
test('every base public space is listed, executes its cost, and cannot be reused by another player',()=>{
 for(const space of PUBLIC_SPACES.filter(x=>!x.ship)){let s=fixture();for(const p of s.players)s.main.federationTokens[p.id]=[{id:'ore',green:true,source:'federation'}];const a=getLegalMainActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id===space.id);assert.ok(a,space.id);const quote=previewMainAction(s,a).cost!;quote[Object.keys(quote)[0]]=0;assert.deepEqual(previewMainAction(s,a).cost,space.cost,'preview cost does not expose catalog mutation');const before=JSON.stringify(s);s=executeGameAction(s,a);assert.ok(s.main.used.includes(space.id));s=drain(s);rejected(s,request(s,{type:'PUBLIC_ACTION',id:space.id}));assert.notEqual(JSON.stringify(s),before);}
});
test('all technology orange actions require uncovered ownership and share per-round usage rules',()=>{
 for(const id of ['charge4','action-ore','action-knowledge','action-qic-credits']){let s=fixture();rejected(s,request(s,{type:'SPECIAL_ACTION',id}));s.main.technologies.p1=[{id,covered:true}];rejected(s,request(s,{type:'SPECIAL_ACTION',id}));s.main.technologies.p1[0].covered=false;assert.ok(getLegalMainActions(s).some(a=>a.type==='SPECIAL_ACTION'&&a.id===id));s=act(s,{type:'SPECIAL_ACTION',id});s=drain(s);s.action.currentPlayerId='p1';rejected(s,request(s,{type:'SPECIAL_ACTION',id}));}
});
test('research top-level rewards consume a preexisting green token and grant resources exactly once',()=>{
 for(const track of ['terraforming','artificialIntelligence','gaiaProject','economy','science'] as const){let s=fixture();s.players[0].research[track]=4;s.players[0].resources={ore:0,credits:0,knowledge:4,qic:0,vp:20};s.players[0].power.bowls=[0,8,0];s.main.roundScoring[0]='mine';s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];s.main.reservedFederation='knowledge';s=act(s,{type:'RESEARCH',track});assert.equal(s.players[0].research[track],5);assert.equal(s.main.federationTokens.p1[0].green,false);
  if(track==='terraforming'){assert.equal(s.main.federationTokens.p1.length,2);assert.equal(s.players[0].resources.knowledge,2);assert.equal(s.players[0].resources.vp,26);}
  if(track==='artificialIntelligence')assert.equal(s.players[0].resources.qic,4);
  if(track==='gaiaProject')assert.equal(s.players[0].resources.vp,24);
  if(track==='economy'){assert.equal(s.players[0].resources.ore,3);assert.equal(s.players[0].resources.credits,6);assert.deepEqual(s.players[0].power.bowls,[0,2,6]);}
  if(track==='science')assert.equal(s.players[0].resources.knowledge,9);
  s.action.currentPlayerId='p1';rejected(s,request(s,{type:'RESEARCH',track}));
 }
});
test('federation rescore grants rewards without a new token or restored green side or formation scoring',()=>{
 let s=fixture();s.main.roundScoring[0]='federation';s.main.federationTokens.p1=[{id:'knowledge',green:false,source:'federation'}];const vp=s.players[0].resources.vp;s=act(s,{type:'PUBLIC_ACTION',id:'qic-rescore'});s=act(s,{type:'CHOOSE_RESCORE',index:0});assert.equal(s.players[0].resources.vp,vp+6);assert.equal(s.main.federationTokens.p1.length,1);assert.equal(s.main.federationTokens.p1[0].green,false);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: repeated turns stay in the round until every player explicitly passes`,()=>{
 let s=fixture(mode,count);const income=JSON.stringify(s.round.incomeRecords),boosters=JSON.stringify(s.round.selectedBoosters);
 // Follow the UI flow: one main action, any follow-ups, then END_TURN. Two full laps are not two rounds.
 for(let lap=0;lap<2;lap++)for(const id of s.playerOrder){
  assert.equal(s.action.currentPlayerId,id);
  s=executeGameAction(s,{...request(s,{type:'RESEARCH',track:'terraforming'}),holdTurn:true});s=drain(s);
  assert.equal(s.action.currentPlayerId,id);assert.ok(s.main.postAction);
  s=act(s,{type:'END_TURN'});
  assert.equal(s.round.number,1);assert.equal(s.round.phase,'action');assert.deepEqual(s.main.passed,[]);
  assert.equal(JSON.stringify(s.round.incomeRecords),income,'turn completion must not apply income');
  assert.equal(JSON.stringify(s.round.selectedBoosters),boosters,'turn completion must not exchange boosters');
 }
 assert.equal(s.action.currentPlayerId,'p1');assert.equal(s.action.turn,count*2);
 // All but the final seat pass. Passed players are skipped, but the round remains active.
 for(const id of s.playerOrder.slice(0,-1)){
  assert.equal(s.action.currentPlayerId,id);s=act(s,{type:'PASS',boosterId:s.round.availableBoosters[0]});
  assert.equal(s.round.number,1);assert.equal(s.round.phase,'action');assert.ok(s.main.passed.includes(id));
  assert.equal(getLegalGameActions(s,id).length,0);
 }
 const last=s.playerOrder.at(-1)!;
 for(let turn=0;turn<2;turn++){
  assert.equal(s.action.currentPlayerId,last);
  s=executeGameAction(s,{...request(s,{type:'PUBLIC_ACTION',id:turn===0?'power-ore':'power-credits'}),holdTurn:true});s=drain(s);s=act(s,{type:'END_TURN'});
  assert.equal(s.action.currentPlayerId,last,'the sole unpassed player acts again');assert.equal(s.round.number,1);assert.equal(s.round.phase,'action');
 }
 s=act(s,{type:'PASS',boosterId:s.round.availableBoosters[0]});
 assert.equal(s.round.number,2);assert.equal(s.round.phase,'income');assert.equal(s.firstPlayerId,'p1');
});

test('map highlights distinguish build range from QIC extension and do not include other main actions',()=>{
 for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const){
  const s=fixture(mode,count),builds=getLegalActions(s),actions=getLegalMainActions(s),targets=mapTargets(s,builds,actions);
  assert.ok(targets.normal.length);assert.ok(targets.extended.length);
  assert.deepEqual(targets.normal.map(key),builds.filter(a=>a.cost.range.qic===0).map(a=>key(a.position)));
  assert.deepEqual(targets.extended.map(key),builds.filter(a=>a.cost.range.qic>0).map(a=>key(a.position)));
  const upgrade=actions.find(a=>a.type==='UPGRADE')!;assert.ok(upgrade);
  assert.ok(![...targets.normal,...targets.extended].some(c=>key(c)===key(upgrade.position)),'an upgrade target is not a reachable mine target');
  if(mode==='lost-fleet')assert.ok(![...targets.normal,...targets.extended].some(c=>s.map.sectors.some(x=>x.kind==='Interspace'&&SHIPS.includes(x.id)&&key(x.center)===key(c))));
 }
});
test('pending target highlights use only the chosen effect, including bonus range',()=>{
 let s=fixture();s.round.selectedBoosters.p1='base-05';s=act(s,{type:'SPECIAL_ACTION',id:'booster-range'});
 const actions=getLegalMainActions(s),targets=mapTargets(s,getLegalActions(s),actions);
 const positions=actions.flatMap(a=>'position' in a&&a.position?[key(a.position)]:[]);
 assert.ok(positions.length);assert.deepEqual(new Set(targets.normal.map(key)),new Set(positions));assert.deepEqual(targets.extended,[]);
});
test('map clears action highlights while charging, ending a turn, or editing a federation',()=>{
 const s=fixture(),builds=getLegalActions(s),actions=getLegalMainActions(s);
 assert.deepEqual(mapTargets(s,builds,actions,true),{normal:[],extended:[]});
 s.action.pendingPower=[{playerId:'p2',power:1}];assert.deepEqual(mapTargets(s,builds,actions),{normal:[],extended:[]});
 s.action.pendingPower=[];s.main.postAction=true;assert.deepEqual(mapTargets(s,builds,actions),{normal:[],extended:[]});
 s.main.postAction=false;s.round.phase='income';assert.deepEqual(mapTargets(s,builds,actions),{normal:[],extended:[]});
});

for(const count of [2,3,4] as const)test(`lost-fleet/${count}: explored shuttles retain arrival order across JSON and next round`,()=>{
 let s=fixture('lost-fleet',count);
 const arrival:string[]=[];
 for(let i=0;i<count;i++){
  const owner=s.action.currentPlayerId;
  arrival.push(owner);
  s=act(s,{type:'EXPLORE',ship:'eclipse'});s=drain(s);
  assert.deepEqual(s.main.shipSlots.eclipse,arrival);
  assert.deepEqual(JSON.parse(JSON.stringify(s)).main.shipSlots.eclipse,arrival);
 }
 s=act(s,{type:'PUBLIC_ACTION',id:'power-ore'});s=drain(s);
 assert.ok(s.main.used.includes('power-ore'));
 while(s.round.phase==='action')s=act(s,{type:'PASS',boosterId:s.round.availableBoosters[0]});
 assert.equal(s.round.number,2);assert.deepEqual(s.main.used,[]);
 assert.deepEqual(s.main.shipSlots.eclipse,arrival);
});

for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: track technology automatically advances, blocked tracks still grant tile`,()=>{
 for(const level of [0,2,4,5]){
  let s=fixture(mode,count);s.players[0].research.science=level;
  s.main.technologySlots.find(t=>t.id==='vp7')!.track='science';
  s.main.pending=[{playerId:'p1',kind:'technology'}];
  const before=JSON.stringify(s),a=request(s,{type:'CHOOSE_TECH',id:'vp7'});
  assert.equal(previewMainAction(s,a).legal,true);assert.equal(JSON.stringify(s),before);
  const next=executeGameAction(s,a);
  assert.ok(next.main.technologies.p1.some(t=>t.id==='vp7'));
  assert.equal(next.players[0].research.science,level<4?level+1:level);
  assert.ok(!next.main.pending.some(p=>p.kind==='research'));
  assert.deepEqual(executeGameAction(JSON.parse(before),a),next);
 }
 let s=fixture(mode,count);s.players[0].research.science=4;
 s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];
 s.main.technologySlots.find(t=>t.id==='vp7')!.track='science';s.main.pending=[{playerId:'p1',kind:'technology'}];
 s=act(s,{type:'CHOOSE_TECH',id:'vp7'});
 assert.equal(s.players[0].research.science,5);assert.equal(s.main.federationTokens.p1[0].green,false);
});
test('automatic technology research retains Brainstone charge choice',()=>{
 let s=fixture();s.players[0].factionId='taklons';s.players[0].power={bowls:[0,4,0],brainstone:1};s.players[0].research.science=2;
 s.main.technologySlots.find(t=>t.id==='vp7')!.track='science';s.main.pending=[{playerId:'p1',kind:'technology'}];
 s=act(s,{type:'CHOOSE_TECH',id:'vp7'});
 assert.equal(s.players[0].research.science,3);assert.equal(s.main.pending[0].kind,'charge');
 assert.equal(s.action.currentPlayerId,'p1');assert.ok(getLegalMainActions(s).every(a=>a.type==='CHOOSE_CHARGE'));
});

for(const count of [2,3,4] as const)test(`lost-fleet/${count}: instant Gaia booster converts immediately and survives JSON replay`,()=>{
 let s=fixture('lost-fleet',count);
 s.round.selectedBoosters.p1='lost-fleet-04';
 s=act(s,{type:'SPECIAL_ACTION',id:'booster-gaia'});
 const choice=getLegalMainActions(s).find(a=>a.type==='CHOOSE_GAIA');assert.ok(choice);
 s=executeGameAction(s,choice);
 assert.equal(s.planetOverrides.length,1);
 assert.equal(s.planetOverrides[0].planet,'gaia');
 assert.equal(key(s.planetOverrides[0].position),key(s.gaiaformersOnBoard[0].position));
 assert.deepEqual(JSON.parse(JSON.stringify(s)).planetOverrides,s.planetOverrides);
});
