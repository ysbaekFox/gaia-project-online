import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {key} from '../src/map/hex.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {getLegalMainActions,previewMainAction,passPoints} from '../src/game/main-actions.ts';
import {firstRoundIncome,startIncome} from '../src/game/round.ts';
import {scoreEvent,structurePower} from '../src/game/effects.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';
import {BASIC_TECH,ADVANCED_TECH,EXP_ADVANCED,TECH_NAMES} from '../src/game/main-state.ts';
import {TECH_TIMING} from '../src/game/technology-timing.ts';
import {technologyGroups,technologyPairs} from '../src/ui/player-card-content.ts';
import type {RulesMode,PlayerCount} from '../src/map/state.ts';
import type {Resources} from '../src/game/resources.ts';
const groups={
 income:['income-ore-power','income-credits','income-credits-knowledge'],
 special:['charge4','action-ore','action-knowledge','action-qic-credits'],
 instant:['ore-qic','types-knowledge','vp7','lf-resources','lf-mine','mines-vp','trading-vp','gaia-vp-instant','sectors-vp','sectors-ore','federations-vp','large-vp','deep-vp'],
 pass:['pass-labs','pass-federations','pass-types','pass-asteroid','pass-deep'],
 event:['gaia-vp','event-research','event-mine','event-trading','event-terraform','event-ship'],
 passive:['structure-power','lf-range'],
};
const incomes:Record<string,Record<string,number>>={'income-credits':{credits:4},'income-credits-knowledge':{credits:1,knowledge:1},'income-ore-power':{ore:1,charge:1}};
function fixture(mode:RulesMode,count:PlayerCount){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'tech-audit'}),createPlayers((['ambas','terrans','xenos','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);
 // Rich, isolated effect fixture: two mines, trading station, lab, institute and two academies.
 // No game example is exported from this fixture.
 const cells=getCells(s.map).filter(c=>c.planet&&c.planet!=='transdim'&&!s.structures.some(x=>x.ownerId!=='p1'&&key(x.position)===key(c)));
 const selected=[cells.find(c=>c.planet==='gaia')!,...(mode==='lost-fleet'?[cells.find(c=>c.kind==='DeepSpace'&&c.planet!=='gaia')!]:[])];
 for(const cell of cells)if(selected.length<7&&cell.planet!=='gaia'&&!selected.includes(cell))selected.push(cell);
 assert.ok(selected.every(Boolean));
 s.structures=s.structures.filter(x=>x.ownerId!=='p1');
 for(const [i,type] of (['mine','mine','tradingStation','researchLab','planetaryInstitute','academy','academy'] as const).entries())s.structures.push({id:`audit-${i}`,ownerId:'p1',type,position:{q:selected[i].q,r:selected[i].r}});
 const p=s.players[0];p.supply={mine:6,tradingStation:3,researchLab:2,planetaryInstitute:0,academy:0};
 p.resources={ore:0,credits:0,knowledge:0,qic:20,vp:40};p.research.science=4;p.power.bowls=[8,0,0];
 s.main.roundScoring=[];delete s.round.selectedBoosters.p1;
 s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'},{id:'credits',green:false,source:'federation'}];
 return {s,counts:{types:new Set(selected.map(c=>c.planet)).size,sectors:new Set(selected.filter(c=>c.kind!=='Interspace').map(c=>c.sectorId)).size,deep:new Set(selected.filter(c=>c.kind==='DeepSpace').map(c=>c.sectorId)).size,asteroid:selected.filter(c=>c.planet==='asteroid').length}};
}
function delta(before:Resources,after:Resources){return Object.fromEntries(Object.keys(before).flatMap(k=>{const v=after[k as keyof Resources]-before[k as keyof Resources];return v?[[k,v]]:[]}));}
function request(s:GameState){return {playerId:'p1',turn:s.action.turn,revision:s.main.revision};}

test('all 33 technology IDs have explicit timing; covered income is never an instant tile',()=>{
 assert.equal(Object.keys(TECH_TIMING).length,33);
 assert.deepEqual(Object.keys(TECH_TIMING).sort(),Object.keys(TECH_NAMES).sort());
 for(const [timing,ids] of Object.entries(groups))for(const id of ids){
  assert.equal(TECH_TIMING[id],timing);
  const grouped=technologyGroups([{id,covered:false}],'lost-fleet');
  const bucket=timing==='instant'?'stack':timing==='income'?'income':timing==='special'?'special':'passive';
  assert.deepEqual(grouped[bucket].map(t=>t.id),[id]);
 }
 const orphan=technologyGroups([{id:'income-credits',covered:true}],'base');assert.equal(orphan.stack.length,0);assert.equal(orphan.income.length,0);assert.equal(orphan.covered.length,1);
 for(const id of ['mines-vp','event-mine','action-ore']){
  const tiles=[{id:'income-credits',covered:true},{id,covered:false,covers:'income-credits'}];
  assert.equal(technologyPairs(tiles,'base').get(id)?.id,'income-credits');
 }
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const){
 test(`technology audit ${mode}/${count}: every acquisition, income, pass and repeatable action`,()=>{
  const {s:base,counts:c}=fixture(mode,count);
  const ids=[...BASIC_TECH,...ADVANCED_TECH,...(mode==='lost-fleet'?[...EXP_ADVANCED,'lf-resources','lf-mine','lf-range']:[])];
  const instant:Record<string,Partial<Resources>>={'ore-qic':{ore:1,qic:1},'types-knowledge':{knowledge:c.types},vp7:{vp:7},'lf-resources':{ore:1,knowledge:3},'mines-vp':{vp:4},'trading-vp':{vp:4},'gaia-vp-instant':{vp:2},'sectors-vp':{vp:c.sectors*2},'sectors-ore':{ore:c.sectors},'federations-vp':{vp:10},'large-vp':{vp:18},'deep-vp':{vp:c.deep*4}};
  const pass:Record<string,number>={'pass-labs':3,'pass-federations':6,'pass-types':c.types,'pass-asteroid':c.asteroid*2,'pass-deep':c.deep*3};
  const special:Record<string,Partial<Resources>>={'action-ore':{ore:3},'action-knowledge':{knowledge:3},'action-qic-credits':{qic:1,credits:5}};
  const events:Record<string,[string,number]>={'gaia-vp':['gaia',3],'event-research':['research',2],'event-mine':['mine',3],'event-trading':['trading',3],'event-terraform':['terraform',2],'event-ship':['ship',4]};
  for(const id of ids){
   const s=structuredClone(base),advanced=ADVANCED_TECH.includes(id)||EXP_ADVANCED.includes(id);
   s.main.technologySlots=[{id,remaining:count,...(advanced?{advanced:true,track:'science' as const}:{})},{id:'charge4',remaining:count}];
   if(advanced)s.main.technologies.p1=[{id:'charge4',covered:false}];
   s.main.pending=[{playerId:'p1',kind:'technology'}];
   const a={type:'CHOOSE_TECH' as const,id,...request(s),...(advanced?{cover:'charge4'}:{})};
   assert.equal(previewMainAction(s,a).legal,true,id);
   let next=executeGameAction(s,a);
   assert.deepEqual(delta(s.players[0].resources,next.players[0].resources),Object.fromEntries(Object.entries(instant[id]??{}).filter(([,v])=>v)),`${id}: acquisition reward`);
   assert.deepEqual(next.players[0].power,s.players[0].power,`${id}: no automatic special-action charge`);
   const source=firstRoundIncome(next,next.players[0]).find(x=>x.id===id);
   assert.deepEqual(source?.income,incomes[id],`${id}: income timing/amount`);
   assert.equal(passPoints(next,next.players[0]),pass[id]??0,`${id}: pass reward`);
   for(const event of ['gaia','research','mine','trading','terraform','ship']){
    const scored=structuredClone(next),before=scored.players[0].resources.vp;
    scoreEvent(scored,scored.players[0],event);
    assert.equal(scored.players[0].resources.vp-before,events[id]?.[0]===event?events[id][1]:0,`${id}: ${event}`);
   }
   if(id==='lf-mine'){
    assert.deepEqual(next.main.pending[0].bonus,{steps:2,free:true});
    const mine=getLegalMainActions(next).find(a=>a.type==='CHOOSE_MINE');assert.ok(mine);const quote=previewMainAction(next,mine);assert.equal(quote.legal,true);assert.equal(quote.cost?.credits??0,0);next=executeGameAction(next,mine);assert.equal(next.structures.length,s.structures.length+1);
   }
   if(groups.special.includes(id)){
    next.main.pending=[];next.action.currentPlayerId='p1';
    const use={type:'SPECIAL_ACTION' as const,id,...request(next)},before=structuredClone(next.players[0].resources);
    assert.ok(getLegalMainActions(next).some(a=>a.type==='SPECIAL_ACTION'&&a.id===id));
    next=executeGameAction(next,use);
    assert.deepEqual(delta(before,next.players[0].resources),special[id]??{});
    if(id==='charge4')assert.deepEqual(next.players[0].power.bowls,[4,4,0]);
    next.action.currentPlayerId='p1';assert.equal(previewMainAction(next,{...use,...request(next)}).legal,false);
    next.main.used=[];assert.equal(previewMainAction(next,{...use,...request(next)}).legal,true);
   }
   if(id==='structure-power'){
    const pi=next.structures.find(x=>x.ownerId==='p1'&&x.type==='planetaryInstitute')!;
    assert.equal(structurePower(next,pi),4);next.main.technologies.p1.find(t=>t.id===id)!.covered=true;assert.equal(structurePower(next,pi),3);
   }
   if(id==='lf-range'){
    next.main.pending=[];next.action.currentPlayerId='p1';
    const target=getCells(next.map).find(c=>c.planet==='swamp'&&!next.structures.some(x=>key(x.position)===key(c)))!;
    next.players[0].resources.ore=15;next.players[0].resources.credits=30;
    const mine={type:'BUILD_MINE' as const,...request(next),position:target};
    const withTile=previewBuildMine(next,mine);next.main.technologies.p1.find(t=>t.id===id)!.covered=true;
    const without=previewBuildMine(next,mine);assert.ok(withTile.cost&&without.cost);assert.equal(withTile.cost.range.basicRange,without.cost.range.basicRange+1);
   }
   // Covering suppresses all future income, events and special actions, without refunds.
   const covered=structuredClone(next);covered.main.technologies.p1.forEach(t=>t.covered=true);
   assert.equal(firstRoundIncome(covered,covered.players[0]).some(x=>x.id===id),false);
   assert.equal(passPoints(covered,covered.players[0]),0);
   const before=covered.players[0].resources.vp;for(const e of ['gaia','research','mine','trading','terraform','ship'])scoreEvent(covered,covered.players[0],e);assert.equal(covered.players[0].resources.vp,before);
  }
 });
 test(`4-credit income ${mode}/${count}: 17 stays 17 on acquisition, +4 only at future income phases`,()=>{
  const {s}=fixture(mode,count);s.players[0].resources.credits=17;
  s.main.technologySlots=[{id:'income-credits',remaining:count,track:'economy'}];s.players[0].research.economy=0;
  s.main.pending=[{kind:'technology',playerId:'p1'}];
  const acquired=executeGameAction(s,{type:'CHOOSE_TECH',id:'income-credits',...request(s)});
  assert.equal(acquired.players[0].resources.credits,17);assert.equal(acquired.players[0].research.economy,1);
  const control=structuredClone(acquired);control.main.technologies.p1=[];
  for(let round=2;round<=3;round++){
   const withTech=structuredClone(acquired),without=structuredClone(control);
   for(const state of [withTech,without]){state.round.number=round;state.round.incomeApplied=false;state.round.incomeRecords=[];state.round.pendingIncome=[];state.players[0].resources.credits=0;startIncome(state);}
   assert.equal(withTech.players[0].resources.credits-without.players[0].resources.credits,4);
  }
 });
}
