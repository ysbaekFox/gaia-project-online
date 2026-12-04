/** Tiny real-room collection -> dataset -> training -> evaluation integration check. */
import {defaultLearning,runLearning} from '../server/learning-loop.ts';
const out=process.argv[2];if(!out)throw new Error('<새 출력 경로>');
await runLearning({...defaultLearning,strategyVersion:'expert-strategy-v2',fixedSetupSeed:'fixed-board-01',evalSetups:1,seed:'planning-v2-smoke',cycles:1,games:2,concurrency:2,iterations:2,depth:2,branching:4,maxCandidates:24,samplesPerGame:8,epochs:1,device:'cpu'},out);
