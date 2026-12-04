import test from 'node:test';
import assert from 'node:assert/strict';
import {technologyGroups,MAIN_HISTORY_ACTIONS} from '../src/ui/player-card-content.ts';
test('main history excludes replies, choices, free actions and turn end',()=>{
 for(const type of ['BUILD_MINE','UPGRADE','SPECIAL_ACTION','PASS'])assert.ok(MAIN_HISTORY_ACTIONS.has(type));
 for(const type of ['RESOLVE_POWER','RESOLVE_INCOME','CHOOSE_TECH','FREE_ACTION','END_TURN','place-initial-structure'])assert.ok(!MAIN_HISTORY_ACTIONS.has(type));
});
test('covered tiles underneath instant advanced tiles; live effects grouped independently',()=>{
 const tiles=[{id:'mines-vp',covered:false},{id:'vp7',covered:false},{id:'ore-qic',covered:true},{id:'income-credits',covered:false},{id:'event-mine',covered:false},{id:'action-ore',covered:false},{id:'pass-types',covered:false}];
 const before=JSON.stringify(tiles);
 const groups=technologyGroups(tiles,'lost-fleet');
 assert.deepEqual(groups.stack.map(t=>t.id),['vp7','mines-vp']);
 assert.deepEqual(groups.covered.map(t=>t.id),['ore-qic']);
 assert.deepEqual(groups.income.map(t=>t.id),['income-credits']);
 assert.deepEqual(groups.passive.map(t=>t.id),['event-mine','pass-types']);
 assert.deepEqual(groups.special.map(t=>t.id),['action-ore']);
 assert.equal(JSON.stringify(tiles),before);
});

test('covered base follows the advanced tile, including old history-based saves',async()=>{
 const {technologyPairs}=await import('../src/ui/player-card-content.ts');
 const tiles=[{id:'ore-qic',covered:true},{id:'event-mine',covered:false,covers:'ore-qic'}];
 assert.equal(technologyPairs(tiles,'base').get('event-mine')?.id,'ore-qic');
 const legacy=[{id:'ore-qic',covered:true},{id:'vp7',covered:true},{id:'event-mine',covered:false},{id:'mines-vp',covered:false}];
 assert.equal(technologyPairs(legacy,'base').size,0);
 const pairs=technologyPairs(legacy,'base',[{type:'CHOOSE_TECH',label:'광산 건설: 3승점 (덮기: 즉시: 7승점)'},{type:'CHOOSE_TECH',label:'즉시: 광산당 2승점 (덮기: 즉시: 광석 1 · QIC 1)'}]);
 assert.equal(pairs.get('event-mine')?.id,'vp7');assert.equal(pairs.get('mines-vp')?.id,'ore-qic');
});
