import test from 'node:test';
import assert from 'node:assert/strict';
import {technologyScenario} from '../scripts/technology-scenario.ts';
import {federationAudit} from '../scripts/federation-audit.ts';
import {federationPlanningValue} from '../scripts/federation-planning.ts';
const scenario=technologyScenario();
test('saved federations were all declared at seven; later upgrades are reported separately',()=>{
 const audit=federationAudit(scenario.replay.initial,scenario.replay.steps);
 assert.deepEqual(audit.map(x=>x.power),[7,7,7,7,7]);
 assert.deepEqual(audit.map(x=>x.finalPower),[11,8,7,7,7]);
});
test('planning prefers seven-power groups and preserves new federation potential',()=>{
 const s=structuredClone(scenario.state);s.round.number=3;
 s.main.technologies.p1=[];s.powerRings=[];
 const template=s.structures[0];
 s.structures=['planetaryInstitute','researchLab','mine','mine'].map((type,i)=>({...template,id:`plan-${i}`,ownerId:'p1',type:type as typeof template.type,position:{q:i,r:0}}));
 s.main.federations=[];
 const exact=federationPlanningValue(s,'p1');
 s.structures[3].type='tradingStation';assert.ok(federationPlanningValue(s,'p1')<exact);
 s.structures[3].type='mine';
 s.main.technologies.p1=[{id:'structure-power',covered:false}];
 const extra=s.structures.pop()!;const fourPlusTwoPlusOne=federationPlanningValue(s,'p1');s.structures.push(extra);
 assert.ok(federationPlanningValue(s,'p1')<fourPlusTwoPlusOne);
 s.main.technologies.p1=[];s.main.federations=[{ownerId:'p1',structures:s.structures.map(x=>x.id),satellites:[],stations:[]}];
 const alreadyFederated=federationPlanningValue(s,'p1');s.structures[3].type='tradingStation';
 assert.ok(federationPlanningValue(s,'p1')<alreadyFederated);
 s.players[0].factionId='ivits';assert.equal(federationPlanningValue(s,'p1'),0);
});
