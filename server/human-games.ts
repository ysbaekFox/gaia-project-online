import {beginFactionAuction} from '../src/game/faction-auction.ts';
import {mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {sha,stable} from './ai-store.ts';
import type {MatchExport} from './ai-store.ts';
import {assertTrainingRecord} from './policy-dataset.ts';
import {startRoom} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {validateFixedSetup} from './fixed-setup.ts';
import type {FixedSetup} from './fixed-setup.ts';

export function startHumanPractice(room:Room,credential:string,revision:number,seed:string,fixed?:FixedSetup):Room {
 if(!fixed||room.ai?.mode!=='opponents')return startRoom(room,credential,revision,seed);
 validateFixedSetup(fixed,room.mode,room.count);
 const started=startRoom(room,credential,revision,fixed.seed);
 const game=room.factionBidding?beginFactionAuction(structuredClone(fixed.initialState)):structuredClone(fixed.initialState);
 return {...started,game,record:{...started.record!,initialState:structuredClone(game),...(!room.factionBidding?{fixedSetup:{fingerprint:fixed.fingerprint}}:{})}};
}
/** Finished wins AND losses; incomplete games stay in the room store without invented outcomes. */
export function saveHumanGame(game:MatchExport,root:string){
 assertTrainingRecord(game);
 if(game.record.source!=='human-ai'||game.record.seats.filter(s=>s.controller==='human').length!==1)throw new Error('사람 1명과 AI의 완료 대국이 필요합니다.');
 const record=structuredClone(game);
 record.record.seats=record.record.seats.map(s=>({...s,nickname:s.playerId.toUpperCase()}));
 const raw=JSON.stringify(record),id=sha(record),group=record.record.fixedSetup?.fingerprint??'general',directory=join(root,group),file=join(directory,`${id}.record.json`);
 mkdirSync(directory,{recursive:true});
 if(existsSync(file)){if(stable(JSON.parse(readFileSync(file,'utf8')))!==stable(record))throw new Error('사람 대국 보관 파일이 다릅니다.');}
 else{writeFileSync(file+'.tmp',raw+'\n',{mode:0o600});renameSync(file+'.tmp',file);}
 return {id,file,group};
}
