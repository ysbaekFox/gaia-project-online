import test from 'node:test';
import assert from 'node:assert/strict';
import {technologyScenario} from '../scripts/technology-scenario.ts';
import {economicReport} from '../scripts/economic-report.ts';
test('economic audit executes the last pass, separates end scoring, and preserves the playable snapshot',()=>{
 const {state}=technologyScenario(),before=structuredClone(state),report=economicReport(state);
 assert.deepEqual(state,before);
 assert.deepEqual(report.players.map(p=>p.finalVP),[134,99,141,101]);
 assert.deepEqual(report.players.map(p=>p.researchPoints),[24,16,16,20]);
 assert.deepEqual(report.players.map(p=>p.objectivePoints),[18,6,36,12]);
 assert.equal(report.publicActions.find(a=>a.id==='twilight-range')?.rounds.length,5);
 assert.equal(report.publicActions.reduce((n,a)=>n+a.rounds.length,0),state.history.filter(h=>h.type==='PUBLIC_ACTION').length);
 assert.equal(report.meetsScoreBenchmark,false);
 assert.equal(report.roundOneRebellionTech,false);
 assert.equal(report.allThreeShips,false);
 assert.equal(report.gaiaProjects,0);
 assert.equal(report.gaiaConversions,0);
 assert.throws(()=>economicReport(technologyScenario().replay.initial),/checkpoint/);
});
