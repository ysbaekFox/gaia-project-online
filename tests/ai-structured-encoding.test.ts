import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement,createInitialGame} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {STRUCTURED_LAYOUT,GLOBAL_FIELDS,CELL_FIELDS,ACTION_FIELDS,encodeStructuredGame,encodeStructuredAction,STRUCTURED_ENCODER} from '../src/ai/structured-encoding.ts';
import {encodingContract,encodeModelState} from '../src/ai/model-encoding.ts';
import {encodeGame} from '../src/ai/encoding.ts';
import {defaultLearning,validateLearning} from '../server/learning-loop.ts';
import {getCells} from '../src/map/state.ts';
import {DIRECTIONS,key} from '../src/map/hex.ts';
import {TECH_NAMES} from '../src/game/main-state.ts';
const setup=()=>createGameSetup({rulesMode:'lost-fleet',playerCount:4,seed:'structured-contract'});
const placed=()=>{let s=setup();while(currentStep(s)){const p=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:p.ownerId,structureType:p.structureType,stepIndex:s.placement.index,position:legalInitialCells(s)[0]});}return s;};
const at=(v:number[],name:string)=>{assert.ok(GLOBAL_FIELDS.includes(name),name);return v[GLOBAL_FIELDS.indexOf(name)];};
test('structured schema is identical in TypeScript and Python; legacy dispatch remains unchanged',()=>{
 assert.deepEqual(JSON.parse(readFileSync('server/structured-layout.json','utf8')),STRUCTURED_LAYOUT);
 for(const fields of [GLOBAL_FIELDS,CELL_FIELDS,ACTION_FIELDS])assert.equal(new Set(fields).size,fields.length);
 const s=setup();assert.deepEqual(encodeModelState(s),encodeGame(s));assert.equal(defaultLearning.encoderVersion,STRUCTURED_ENCODER);assert.throws(()=>encodingContract('wrong'));assert.throws(()=>validateLearning({...defaultLearning,encoderVersion:'wrong'}));
});
test('property order, unordered collections and presentation metadata do not affect structured inputs',()=>{
 const s=placed();s.main.technologies.p1=[{id:'income-credits',covered:false},{id:'vp7',covered:true},{id:'mines-vp',covered:false,covers:'vp7'}];const t=structuredClone(s);
 t.players.reverse();t.structures.reverse();t.map.sectors.reverse();t.main.technologySlots.reverse();t.main.technologies.p1.reverse();t.players.forEach(p=>{p.supply=Object.fromEntries(Object.entries(p.supply).reverse()) as typeof p.supply;p.color='ignored';p.number=99;});t.history=[];
 assert.deepEqual(encodeStructuredGame(s,'p1').vector,encodeStructuredGame(t,'p1').vector);
});
test('named resources, actual income, research and all technology IDs have independent channels',()=>{
 const s=placed();let v=encodeStructuredGame(s,'p1').vector;assert.equal(at(v,'p0/resource/ore'),s.players[0].resources.ore/15);
 s.players[0].research.science=3;s.main.technologies.p1=[{id:'income-credits',covered:false}];s.main.used.push('p1:charge4','power-credits');v=encodeStructuredGame(s,'p1').vector;
 assert.equal(at(v,'p0/research/science'),.6);assert.equal(at(v,'p0/specialUsed/charge4'),1);assert.equal(at(v,'public/power-credits/used'),1);assert.equal(at(v,'p0/tech/income-credits/owned'),1);
 const before=at(v,'p0/income/credits');s.main.technologies.p1[0].covered=true;v=encodeStructuredGame(s,'p1').vector;assert.ok(Math.abs(before-at(v,'p0/income/credits')-4/30)<1e-9);assert.equal(at(v,'p0/tech/income-credits/covered'),1);
 for(const id of Object.keys(TECH_NAMES)){s.main.technologies.p1=[{id,covered:false}];const e=encodeStructuredGame(s,'p1').vector;assert.equal(at(e,`p0/tech/${id}/owned`),1);}
});
test('base and lost-fleet 2/3/4: exact directed hex adjacency, occupancy and padding',()=>{
 for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const){const s=createGameSetup({rulesMode,playerCount,seed:'structured-modes'}),v=encodeStructuredGame(s).vector,cells=getCells(s.map).sort((a,b)=>a.q-b.q||a.r-b.r),index=new Map(cells.map((c,i)=>[key(c),i]));assert.equal(v.length,STRUCTURED_LAYOUT.vectorSize);assert.ok(v.every(Number.isFinite));cells.forEach((c,i)=>{const offset=GLOBAL_FIELDS.length+i*CELL_FIELDS.length;assert.equal(v[offset],1);DIRECTIONS.forEach((d,j)=>assert.equal(v[offset+3+j],(index.get(key({q:c.q+d.q,r:c.r+d.r}))??-1)+1));});assert.ok(v.slice(GLOBAL_FIELDS.length+cells.length*CELL_FIELDS.length).every(n=>n===0));}
});
test('all 18 faction player boards encode finite fields and separate Gaia-area formers',()=>{
 const map=setup().map;for(const f of FACTIONS){const others=FACTIONS.filter(x=>x.boardId!==f.boardId).filter((x,i,a)=>a.findIndex(y=>y.boardId===x.boardId)===i).slice(0,3);const s=createInitialGame(map,createPlayers([f.id,...others.map(x=>x.id)]),'p1');s.main.gaiaFormers.p1=1;const v=encodeStructuredGame(s,'p1').vector;assert.ok(v.every(Number.isFinite));assert.equal(at(v,`p0/faction/${f.id}`),1);assert.equal(at(v,'p0/formerGaiaArea'),1/3);}
});
test('action channels use engine costs and actual resource/research/income deltas, without mutating state',()=>{
 const s=placed();s.round.phase='action';s.round.incomeApplied=true;s.action.currentPlayerId='p1';s.players[0].resources.knowledge=10;s.main.holdTurn=true;
 const a={type:'RESEARCH' as const,track:'science' as const,playerId:'p1',turn:s.action.turn,revision:s.main.revision},before=JSON.stringify(s),next=executeGameAction(s,a),v=encodeStructuredAction(s,a,'p1',next);
 assert.equal(JSON.stringify(s),before);assert.equal(v[ACTION_FIELDS.indexOf('cost/knowledge')],4/15);assert.equal(v[ACTION_FIELDS.indexOf('delta/p0/resource/knowledge')],-4/15);assert.equal(v[ACTION_FIELDS.indexOf('delta/p0/research/science')],1/5);assert.equal(v[ACTION_FIELDS.indexOf('type/RESEARCH')],1);assert.deepEqual(v,encodeStructuredAction(s,a,'p1'));
 const other={...a,track:'navigation' as const};assert.notDeepEqual(v,encodeStructuredAction(s,other,'p1'));assert.throws(()=>encodeStructuredAction(s,{...a,track:'unknown'} as never));
});
test('mine totals and ship-prefixed federation choices use explicit nonzero channels',async()=>{
 const {getLegalActions}=await import('../src/game/build-mine.ts');
 const s=placed();s.round.phase='action';s.action.currentPlayerId='p1';s.main.holdTurn=true;Object.assign(s.players[0].resources,{ore:15,credits:30,knowledge:15,qic:10});
 const a=getLegalActions(s,'p1')[0];assert.ok(a);const v=encodeStructuredAction(s,a,'p1');assert.equal(v[ACTION_FIELDS.indexOf('cost/ore')],a.cost.total.ore/15);assert.equal(v[ACTION_FIELDS.indexOf('cost/credits')],a.cost.total.credits/30);assert.ok(v[ACTION_FIELDS.indexOf('cost/ore')]>0);
 const board=getCells(s.map).sort((a,b)=>a.q-b.q||a.r-b.r),index=board.findIndex(c=>key(c)===key(a.position)),state=encodeStructuredGame(s,'p1').vector;assert.equal(state[GLOBAL_FIELDS.length+index*CELL_FIELDS.length+CELL_FIELDS.indexOf('mine/cost/ore')],a.cost.total.ore/15);
 s.main.pending=[{kind:'federation-token',playerId:'p1'}];s.main.explored.p1=['rebellion'];s.main.federationSupply['rebellion:gold-credits']=1;
 const f=encodeStructuredAction(s,{type:'CHOOSE_FEDERATION',playerId:'p1',turn:s.action.turn,revision:s.main.revision,id:'rebellion:gold-credits'},'p1');assert.equal(f[ACTION_FIELDS.indexOf('id/gold-credits')],1);assert.equal(f[ACTION_FIELDS.indexOf('ship/rebellion')],1);
});
test('recorded action equality ignores only transport metadata, not meaningful choices',async()=>{
 const {semanticActionKey}=await import('../src/ai/model-encoding.ts');
 const a={type:'RESEARCH' as const,playerId:'p1',turn:1,revision:1,track:'science' as const};assert.equal(semanticActionKey(a),semanticActionKey({...a,turn:999,holdTurn:true}));assert.notEqual(semanticActionKey(a),semanticActionKey({...a,track:'economy'}));
});
test('batched action encoding equals individual results and does not retain mutable state',async()=>{
 const {getLegalActions}=await import('../src/game/build-mine.ts');const {encodeModelActions}=await import('../src/ai/model-encoding.ts');
 const s=placed();s.round.phase='action';s.action.currentPlayerId='p1';s.main.holdTurn=true;Object.assign(s.players[0].resources,{ore:15,credits:30,qic:10});
 const actions=getLegalActions(s,'p1').slice(0,8),after=actions.map(a=>executeGameAction(s,a));assert.ok(actions.length>1);
 const one=()=>actions.map((a,i)=>encodeStructuredAction(s,a,'p1',after[i]));assert.deepEqual(encodeModelActions(s,actions,STRUCTURED_ENCODER,'p1',after),one());
 s.players[0].resources.credits--;const changed=actions.map(a=>executeGameAction(s,a));assert.deepEqual(encodeModelActions(s,actions,STRUCTURED_ENCODER,'p1',changed),actions.map((a,i)=>encodeStructuredAction(s,a,'p1',changed[i])));
});
