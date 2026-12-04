import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {freeActionPlan} from '../src/ai/free-action-plan.ts';
import {openingActionPlan,allowOpeningAction} from '../src/ai/opening-policy.ts';
import {federationProposals} from '../src/ai/federation-candidates.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import type {GameState} from '../src/game/setup.ts';
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-federation-funding/${name}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction;failure:string};
const bind=(s:GameState,a:GameAction)=>({...a,turn:s.action.turn,revision:s.main.revision,holdTurn:true}) as GameAction;
for(const name of ['insufficient-tokens','shorter-route'])test(`recorded ${name}: reject invalid funded routes without aborting the decision`,()=>{
 const {state:s,request:a,failure}=fixture(name),before=structuredClone(s),after=executeGameAction(s,{...a,holdTurn:true});
 const proposals=federationProposals(after,a.playerId,{maxGroups:2,maxSubsets:4,maxRoots:4,maxRoutes:1},()=>{}).actions;
 const invalid=proposals.filter(g=>!previewGameAction(s,bind(s,g)).legal&&previewGameAction(after,bind(after,g)).legal===false);
 assert.ok(invalid.some(g=>{const p=previewGameAction(after,bind(after,g));return !p.legal&&p.reason===failure;}));
 const plan=freeActionPlan(s,a.playerId,a);
 if(plan){let replay=s;for(const raw of plan.actions){assert.ok(previewGameAction(replay,raw).legal);replay=executeGameAction(replay,raw);}assert.deepEqual({...replay,history:[]},plan.state);}
 assert.doesNotThrow(()=>openingActionPlan(s,a.playerId,a));
 const menu=generateCandidates(s,a.playerId,{maxCandidates:16,maxExpandedChecks:16,maxFreeCount:4,accept:g=>allowOpeningAction(s,a.playerId,g)});
 assert.ok(menu.candidates.length);for(const c of menu.candidates)assert.ok(previewGameAction(s,c.action).legal);
 assert.deepEqual(s,before);
});
test('one ore can still fund one necessary satellite and a real seven-power federation',()=>{
 const {state:s}=JSON.parse(readFileSync(new URL('./fixtures/ai-federation/decision-126.json',import.meta.url),'utf8')) as {state:GameState};
 const p=s.players.find(p=>p.id==='p4')!;p.power.bowls=[0,0,0];p.resources.ore=2;const before=structuredClone(s);
 const a:GameAction={type:'FREE_ACTION',id:'ore-token',playerId:p.id,turn:s.action.turn,revision:s.main.revision};
 const plan=freeActionPlan(s,p.id,a);assert.ok(plan);assert.equal(plan.reason,'fund-main-action');
 const goal=plan.actions.at(-1)!;assert.equal(goal.type,'FORM_FEDERATION');assert.equal(previewGameAction(s,bind(s,goal)).legal,false);
 let next=s;for(const a of plan.actions){assert.ok(previewGameAction(next,a).legal);next=executeGameAction(next,a);}
 assert.equal(next.main.federations.length,s.main.federations.length+1);assert.equal(next.players.find(p=>p.id==='p4')!.resources.ore,1);
 assert.equal(next.main.pending[0].kind,'federation-token');assert.deepEqual({...next,history:[]},plan.state);assert.deepEqual(s,before);
});
