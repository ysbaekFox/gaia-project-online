import test from 'node:test';
import assert from 'node:assert/strict';
import {FACTIONS,createPlayers,faction} from '../src/game/factions.ts';
import type {FactionId,StructureType} from '../src/game/factions.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {serializeGameSnapshot,createGameSnapshot} from '../src/game/snapshot.ts';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import type {MainRequest} from '../src/game/main-actions.ts';
import {structurePower,planetAt} from '../src/game/effects.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';
import {distance} from '../src/map/layouts.ts';
import {key} from '../src/map/hex.ts';
const modes=(id:FactionId):('base'|'lost-fleet')[]=>faction(id).expansion?['lost-fleet']:['base','lost-fleet'];
function restore(s:GameState){const r=loadGameSnapshot(serializeGameSnapshot(s));assert.deepEqual(r,s);assert.deepEqual(getLegalGameActions(r),getLegalGameActions(s));assert.deepEqual(createGameSnapshot(r).derived,createGameSnapshot(s).derived);return r;}
function step(s:GameState,a:GameAction){const before=structuredClone(s),r=restore(s),next=executeGameAction(s,a);assert.deepEqual(executeGameAction(r,JSON.parse(JSON.stringify(a))),next);assert.deepEqual(s,before);restore(next);return next;}
function request(s:GameState,a:MainRequest):GameAction{return {...a,playerId:s.main.pending[0]?.playerId??s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision};}
const act=(s:GameState,a:MainRequest)=>step(s,request(s,a));
function reject(s:GameState,a:GameAction){const before=structuredClone(s);assert.throws(()=>executeGameAction(restore(s),a));assert.deepEqual(s,before);}
function start(id:FactionId,mode:'base'|'lost-fleet',count:2|3|4=2,check=false){
 const ids: FactionId[]=[id];for(const f of FACTIONS)if(ids.length<count&&!f.expansion&&!ids.some(x=>faction(x).boardId===f.boardId))ids.push(f.id);
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'faction-audit'}),createPlayers(ids),'p1');if(check)restore(s);
 while(currentStep(s)){const p=currentStep(s)!,a={type:'place-initial-structure' as const,ownerId:p.ownerId,stepIndex:s.placement.index,structureType:p.structureType,position:legalInitialCells(s)[0]};if(check)assert.deepEqual(applyInitialPlacement(restore(s),a),applyInitialPlacement(s,a));s=applyInitialPlacement(s,a);}
 for(let i=0;s.round.phase!=='action';i++){assert.ok(i<100);const a=getLegalGameActions(s)[0];assert.ok(a);s=check?step(s,a):executeGameAction(s,a);}
 return s;
}
// Controlled boundary fixtures. Resources/buildings are arranged, not claimed as a full-game replay.
function fixture(id:FactionId,mode:'base'|'lost-fleet',count:2|3|4=2){const s=start(id,mode,count);s.players[0].resources={ore:12,credits:24,knowledge:2,qic:20,vp:40};s.players[0].power.bowls=[6,6,6];if(id!=='bal-taks')s.players[0].research.navigation=4;s.action.currentPlayerId='p1';return s;}
function change(s:GameState,index:number,type:StructureType){const x=s.structures.filter(x=>x.ownerId==='p1')[index];s.players[0].supply[x.type]++;x.type=type;s.players[0].supply[type]--;return x;}
function pi(s:GameState){return s.structures.find(x=>x.ownerId==='p1'&&x.type==='planetaryInstitute')??change(s,0,'planetaryInstitute');}
function drain(s:GameState){for(let i=0;s.main.pending.length||s.action.pendingPower.length;i++){assert.ok(i<40);const choices=getLegalGameActions(s),a=choices.find(a=>a.type==='GAIA_RETURN'&&!a.exchange)??choices[0];assert.ok(a);s=step(s,a);}return s;}
function again(s:GameState){s=drain(s);s.action.currentPlayerId='p1';return s;}
for(const f of FACTIONS)for(const mode of modes(f.id))for(const count of [2,3,4] as const)test(`faction state ${f.id} ${mode}/${count}: normal setup, income, first action`,()=>{
 const s=start(f.id,mode,count,true);const a=getLegalGameActions(s)[0];assert.ok(a);step(s,a);
});
for(const f of FACTIONS)for(const mode of modes(f.id))test(`faction state ${f.id} ${mode}: distinctive state and continuation`,()=>{
 let s=fixture(f.id,mode),p=s.players[0];
 switch(f.id){
 case 'terrans':{pi(s);s.round.phase='gaia';p.gaiaPower=7;s.main.pending=[{playerId:'p1',kind:'gaia-return'}];const bowl=p.power.bowls[1];s=act(s,{type:'GAIA_RETURN',exchange:'ore'});assert.equal(s.players[0].gaiaPower,4);assert.equal(s.players[0].power.bowls[1],bowl+3);s=act(s,{type:'GAIA_RETURN'});assert.equal(s.players[0].power.bowls[1],bowl+7);break;}
 case 'itars':{pi(s);const before=p.gaiaPower;s=act(s,{type:'FREE_ACTION',id:'burn'});assert.equal(s.players[0].gaiaPower,before+1);s.players[0].gaiaPower=8;s.round.phase='gaia';s.main.pending=[{playerId:'p1',kind:'gaia-return'}];s=act(s,{type:'GAIA_RETURN',exchange:'technology'});assert.equal(s.players[0].gaiaPower,4);assert.equal(s.main.pending[0].kind,'technology');s=drain(s);assert.equal(s.players[0].gaiaPower,0);assert.equal(s.main.technologies.p1.length,1);break;}
 case 'taklons':{pi(s);p.power={bowls:[0,4,0],brainstone:1};p.research.science=2;p.resources.knowledge=5;s=act(s,{type:'RESEARCH',track:'science'});assert.equal(s.main.pending[0].kind,'charge');const choices=getLegalGameActions(s);assert.ok(choices.length>1);for(const a of choices)step(s,a);s=again(step(s,choices[0]));s.players[0].power={bowls:[0,0,4],brainstone:2};s.action.pendingPower=[{playerId:'p1',power:2}];const answers=getLegalGameActions(s);for(const a of answers)step(s,a);assert.ok(answers.some(a=>a.type==='RESOLVE_POWER'&&a.accept));break;}
 case 'bal-taks':{p.research.navigation=0;reject(s,request(s,{type:'RESEARCH',track:'navigation'}));p.gaiaformers.available=1;s=act(s,{type:'FREE_ACTION',id:'bal-taks'});assert.equal(s.players[0].gaiaformers.available,0);assert.equal(s.main.gaiaFormers.p1,1);s.round.phase='gaia';s.main.pending=[{playerId:'p1',kind:'gaia-return'}];s=act(s,{type:'GAIA_RETURN'});assert.equal(s.players[0].gaiaformers.available,1);assert.equal(s.main.gaiaFormers.p1,0);break;}
 case 'nevlas':{pi(s);s=act(s,{type:'FREE_ACTION',id:'nevlas'});assert.equal(s.players[0].gaiaPower,1);assert.equal(s.players[0].power.bowls[2],5);s=act(s,{type:'PUBLIC_ACTION',id:'power-tokens'});assert.equal(s.players[0].power.bowls[2],3);break;}
 case 'hadsch-hallas':{reject(s,request(s,{type:'FREE_ACTION',id:'hadsch-qic'}));pi(s);for(const [id,k,cost] of [['hadsch-ore','ore',3],['hadsch-knowledge','knowledge',4],['hadsch-qic','qic',4]] as const){const before=s.players[0].resources;s=act(s,{type:'FREE_ACTION',id});assert.equal(s.players[0].resources[k],before[k]+1);assert.equal(s.players[0].resources.credits,before.credits-cost);}break;}
 case 'ambas':{const institute=pi(s),mine=s.structures.find(x=>x.ownerId==='p1'&&x.type==='mine')!,position={...mine.position},old={...institute.position};s.main.federations=[{ownerId:'p1',structures:[institute.id],stations:[],satellites:[]}];s=act(s,{type:'SPECIAL_ACTION',id:'ambas',position});assert.deepEqual(s.structures.find(x=>x.id===institute.id)!.position,position);assert.deepEqual(s.structures.find(x=>x.id===mine.id)!.position,old);assert.ok(s.main.federations[0].structures.includes(mine.id));break;}
 case 'firaks':{pi(s);const lab=change(s,1,'researchLab');s=act(s,{type:'SPECIAL_ACTION',id:'firaks',position:lab.position});assert.equal(s.structures.find(x=>x.id===lab.id)!.type,'tradingStation');assert.equal(s.main.pending[0].kind,'research');s=drain(s);break;}
 case 'bescods':{pi(s);assert.equal(structurePower(s,s.structures.find(x=>x.ownerId==='p1'&&x.type==='planetaryInstitute')!),4);s=act(s,{type:'SPECIAL_ACTION',id:'bescods'});assert.equal(s.main.pending[0].lowest,true);const actions=getLegalGameActions(s);assert.ok(actions.length);for(const a of actions)if(a.type==='CHOOSE_RESEARCH'&&a.track)assert.equal(s.players[0].research[a.track],Math.min(...Object.values(s.players[0].research)));s=step(s,actions[0]);break;}
 case 'gleens':{p.resources.qic=0;s=act(s,{type:'FREE_ACTION',id:'power-qic'});assert.equal(s.players[0].resources.qic,0);assert.equal(s.players[0].resources.ore,13);s.players[0].power.bowls[2]=4;const ac=change(s,0,'academy');ac.academy='qic';s.main.academy.p1=['qic'];s=act(s,{type:'FREE_ACTION',id:'power-qic'});assert.equal(s.players[0].resources.qic,1);if(mode==='lost-fleet'){s=act(s,{type:'SPECIAL_ACTION',id:'gleens'});assert.equal(s.main.pending[0].bonus?.range,2);s=drain(s);}break;}
 case 'lantids':{pi(s);const target=s.structures.find(x=>x.ownerId!=='p1')!;const a={type:'BUILD_MINE' as const,playerId:'p1',turn:s.action.turn,position:target.position};s=step(s,a);const mine=s.structures.find(x=>x.ownerId==='p1'&&x.shared)!;assert.ok(mine);assert.equal(s.players[0].resources.knowledge,4);s=again(s);reject(s,request(s,{type:'UPGRADE',position:mine.position,to:'tradingStation'}));break;}
 case 'geodens':case 'darkanians':{pi(s);const cells=getCells(s.map),own=s.structures.filter(x=>x.ownerId==='p1');const a=getLegalGameActions(s).find(a=>a.type==='BUILD_MINE'&&(f.id==='geodens'?!own.some(x=>planetAt(s,x.position)===planetAt(s,a.position)):!own.some(x=>cells.find(c=>key(c)===key(x.position))!.sectorId===cells.find(c=>key(c)===key(a.position))!.sectorId)));assert.ok(a);s=step(s,a);assert.equal(s.players[0].resources.knowledge,f.id==='geodens'?5:3);break;}
 case 'moweyds':{assert.deepEqual(s.main.explored.p1,['tfmars']);pi(s);const x=s.structures.find(x=>x.ownerId==='p1')!,before=structurePower(s,x);s=act(s,{type:'SPECIAL_ACTION',id:'moweyds',position:x.position});assert.equal(structurePower(s,s.structures.find(y=>y.id===x.id)!),before+2);s=again(s);reject(s,request(s,{type:'SPECIAL_ACTION',id:'moweyds',position:x.position}));break;}
 case 'space-giants':{change(s,0,'tradingStation');const x=s.structures.find(x=>x.ownerId==='p1')!;s=act(s,{type:'UPGRADE',position:x.position,to:'planetaryInstitute'});assert.equal(s.main.pending[0].kind,'technology');s=again(s);s=act(s,{type:'SPECIAL_ACTION',id:'space-giants'});assert.equal(s.main.pending[0].bonus?.steps,2);s=drain(s);break;}
 case 'tinkeroids':{for(const tile of ['charge','terraform','qic','terraform3','qic3','knowledge3']){let at=structuredClone(s);at.round.number=tile.endsWith('3')?4:1;at.round.phase='gaia';at.main.pending=[{playerId:'p1',kind:'tinker'}];at=act(at,{type:'CHOOSE_TINKER',id:tile});assert.equal(at.main.tinkerSelected.p1,tile);at=act(at,{type:'SPECIAL_ACTION',id:'tinkeroids'});at=again(at);reject(at,request(at,{type:'SPECIAL_ACTION',id:'tinkeroids'}));}break;}
 case 'ivits':{const a=getLegalGameActions(s).find(a=>a.type==='SPECIAL_ACTION'&&a.id==='ivits');assert.ok(a);s=step(s,a);assert.equal(s.spaceStations.length,1);assert.equal(s.action.pendingPower.length,0);break;}
 case 'xenos':{pi(s);if(mode==='lost-fleet'){s=act(s,{type:'FREE_ACTION',id:'xenos-token'});assert.equal(s.players[0].power.bowls[2],7);}else reject(s,request(s,{type:'FREE_ACTION',id:'xenos-token'}));break;}
 default:assert.fail(`No distinctive scenario: ${f.id}`);
 }
 restore(s);
});
for(const id of ['taklons','itars','nevlas','bal-taks','moweyds'] as const)test(`faction state ${id}: exploration cost, shuttle ownership, Gaia return and limit`,()=>{
 let s=fixture(id,'lost-fleet');const before=structuredClone(s.players[0]);
 s=act(s,{type:'EXPLORE',ship:'eclipse'});assert.ok(s.main.explored.p1.includes('eclipse'));assert.ok(s.main.shipSlots.eclipse.includes('p1'));
 assert.equal(s.players[0].resources.vp,before.resources.vp-(id==='bal-taks'?7:5));
 if(id==='itars'||id==='nevlas')assert.equal(s.players[0].power.bowls.reduce((a,b)=>a+b),before.power.bowls.reduce((a,b)=>a+b)-1);
 if(id==='taklons'){assert.equal(s.players[0].power.brainstone,'gaia');s=drain(s);s.round.phase='gaia';s.main.pending=[{playerId:'p1',kind:'gaia-return'}];s=act(s,{type:'GAIA_RETURN'});assert.equal(s.players[0].power.brainstone,0);}
 s=again(s);reject(s,request(s,{type:'EXPLORE',ship:'eclipse'}));
 if(id==='moweyds'){assert.equal(s.main.explored.p1.length,2);reject(s,request(s,{type:'EXPLORE',ship:'twilight'}));}
});
for(const count of [2,3,4] as const)test(`faction state lantids lost-fleet/${count}: council overlay shared mine reward`,()=>{
 const s=fixture('lantids','lost-fleet',count);pi(s);const p=s.players[0],target=s.structures.find(x=>x.ownerId!=='p1')!;
 const a={type:'BUILD_MINE' as const,playerId:'p1',turn:s.action.turn,position:target.position};
 const preview=previewBuildMine(s,a);assert.ok(preview.legal);assert.equal(preview.rewards.knowledge,2);assert.equal(preview.rewards.power,count===3?1:0);
 const next=step(s,a);assert.equal(next.players[0].resources.knowledge,p.resources.knowledge+2);
 const home=getCells(s.map).find(c=>c.planet==='terra'&&!s.structures.some(x=>key(x.position)===key(c)))!;assert.ok(home);
 const normal=previewBuildMine(s,{...a,position:home});assert.ok(normal.legal);assert.equal(normal.rewards.knowledge,count===2?2:0);step(s,{...a,position:home});
});
for(const mode of ['base','lost-fleet'] as const)for(const id of ['xenos','ivits'] as const)test(`faction state ${id} ${mode}: federation threshold/token ownership`,()=>{
 let s=fixture(id,mode);const cells=getCells(s.map).filter(c=>c.planet&&c.planet!=='transdim');let points:typeof cells=[];
 outer:for(const a of cells)for(const b of cells.filter(c=>distance(c,a)===1))for(const c of cells.filter(c=>key(c)!==key(a)&&distance(c,b)===1)){points=[a,b,c];break outer;}
 assert.equal(points.length,3);s.structures=points.map((position,i)=>({id:`fed-${i}`,ownerId:'p1',type:i===0?'planetaryInstitute':i===1||id==='ivits'?'tradingStation':'mine',position:{q:position.q,r:position.r}}));
 for(const p of s.players.slice(1))p.supply={mine:8,planetaryInstitute:1,tradingStation:4,researchLab:3,academy:2};
 s.players[0].supply={mine:id==='xenos'?7:8,planetaryInstitute:0,tradingStation:id==='xenos'?3:2,researchLab:3,academy:2};
 const ids=s.structures.map(x=>x.id);assert.equal(s.structures.reduce((n,x)=>n+structurePower(s,x),0),id==='xenos'?6:7);
 s=act(s,{type:'FORM_FEDERATION',structureIds:ids,satellites:[]});assert.equal(s.main.pending[0].kind,'federation-token');s=act(s,{type:'CHOOSE_FEDERATION',id:'ore'});assert.equal(s.main.federationTokens.p1.length,1);
 s=again(s);reject(s,request(s,{type:'FORM_FEDERATION',structureIds:ids,satellites:[]}));
});
test('faction state tinkeroids: chosen tile is removed at round end and cannot be selected again',()=>{
 let s=fixture('tinkeroids','lost-fleet');const tile=s.main.tinkerSelected.p1;assert.ok(tile);
 for(let i=0;s.round.number===1;i++){assert.ok(i<10);s=act(s,{type:'PASS',boosterId:s.round.availableBoosters[0]});}
 assert.ok(!s.main.tinkerTiles.p1.includes(tile));assert.equal(s.main.tinkerSelected.p1,undefined);restore(s);
 for(let i=0;s.round.phase!=='action';i++){assert.ok(i<50);const actions=getLegalGameActions(s);if(s.main.pending[0]?.kind==='tinker')assert.ok(actions.every(a=>a.type==='CHOOSE_TINKER'&&a.id!==tile));s=step(s,actions[0]);}
});
for(const mode of ['base','lost-fleet'] as const)test(`faction state ivits ${mode}: one federation expands from seven to fourteen with stations`,()=>{
 let s=fixture('ivits',mode);const cells=getCells(s.map),planets=cells.filter(c=>c.planet&&c.planet!=='transdim');let points:typeof cells=[];
 outer:for(const a of planets)for(const b of planets.filter(c=>distance(c,a)===1))for(const c of planets.filter(c=>key(c)!==key(a)&&distance(c,b)===1)){points=[a,b,c];break outer;}
 assert.equal(points.length,3);s.structures=points.map((position,i)=>({id:`expand-${i}`,ownerId:'p1',type:i===0?'planetaryInstitute':'tradingStation',position:{q:position.q,r:position.r}}));
 for(const p of s.players.slice(1))p.supply={mine:8,planetaryInstitute:1,tradingStation:4,researchLab:3,academy:2};
 s.players[0].supply={mine:8,planetaryInstitute:0,tradingStation:2,researchLab:3,academy:2};
 const ids=s.structures.map(x=>x.id);s=act(s,{type:'FORM_FEDERATION',structureIds:ids,satellites:[]});s=act(s,{type:'CHOOSE_FEDERATION',id:'ore'});s=again(s);
 change(s,1,'academy').academy='knowledge';change(s,2,'academy').academy='qic';s.main.academy.p1=['knowledge','qic'];
 for(let i=0;i<5;i++){const adjacent=[...s.structures.map(x=>x.position),...s.spaceStations.map(x=>x.position)];const position=cells.find(c=>!c.planet&&c.kind!=='Interspace'&&!adjacent.some(x=>key(x)===key(c))&&adjacent.some(x=>distance(x,c)===1));assert.ok(position);s.spaceStations.push({ownerId:'p1',position:{q:position.q,r:position.r}});}
 s=act(s,{type:'FORM_FEDERATION',structureIds:ids,satellites:[]});assert.equal(s.main.federations.length,1);assert.equal(s.main.federations[0].stations.length,5);
 s=act(s,{type:'CHOOSE_FEDERATION',id:'knowledge'});assert.equal(s.main.federationTokens.p1.length,2);s=again(s);reject(s,request(s,{type:'FORM_FEDERATION',structureIds:ids,satellites:[]}));
});
for(const mode of ['base','lost-fleet'] as const)test(`faction state gleens ${mode}: institute federation token survives save and is granted once`,()=>{
 let s=fixture('gleens',mode);const x=change(s,0,'tradingStation');const before=structuredClone(s.players[0].resources);
 s=act(s,{type:'UPGRADE',position:x.position,to:'planetaryInstitute'});assert.equal(s.main.federationTokens.p1.filter(t=>t.id==='gleens').length,1);assert.equal(s.players[0].resources.knowledge,before.knowledge+1);s=again(s);reject(s,request(s,{type:'UPGRADE',position:x.position,to:'planetaryInstitute'}));
});
for(const count of [3,4] as const)test(`faction state moweyds lost-fleet/${count}: start shuttle plus two explorations uses all three`,()=>{
 let s=fixture('moweyds','lost-fleet',count);
 for(const ship of ['eclipse','rebellion'])s=again(act(s,{type:'EXPLORE',ship}));
 assert.equal(s.main.explored.p1.length,3);assert.equal(Object.values(s.main.shipSlots).filter(ids=>ids.includes('p1')).length,3);
 reject(s,request(s,{type:'EXPLORE',ship:'twilight'}));
});
