import test from 'node:test';
import assert from 'node:assert/strict';
import {actionSound,soundNotes,playSound,soundEnabled} from '../src/ui/sound.ts';
test('action families have appropriate distinct cues',()=>{
 const families={BUILD_MINE:'build',UPGRADE:'upgrade',RESEARCH:'research',CHOOSE_TECH:'technology',FORM_FEDERATION:'federation',EXPLORE:'explore',GAIA_PROJECT:'gaia',RESOLVE_POWER:'power',FINISH_INCOME:'income',SPECIAL_ACTION:'special',PASS:'pass',END_TURN:'turn',SELECT_BOOSTER:'technology',FREE_ACTION:'action'};
 for(const [action,sound] of Object.entries(families))assert.equal(actionSound(action),sound);
 for(const notes of Object.values(soundNotes)){assert.ok(notes.length<=4);assert.ok(notes.every(n=>n>=140&&n<=1100));}
});
test('audio is optional during server rendering',()=>{assert.equal(soundEnabled(),false);assert.doesNotThrow(()=>playSound('build'));});
