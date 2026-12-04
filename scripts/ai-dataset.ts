import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {saveDataset,loadDataset,activateDataset,aiRoot} from '../server/ai-store.ts';
import type {MatchExport} from '../server/ai-store.ts';
import {indexDataset} from '../server/qdrant.ts';
import {aiMatchExport} from '../src/multiplayer/ai-room.ts';
import type {Room} from '../src/multiplayer/room.ts';
const [operation,...args]=process.argv.slice(2),root=aiRoot();
if(operation==='build'){
 let records:MatchExport[]=[];
 if(args[0]==='--rooms'){
  const rooms=JSON.parse(readFileSync(resolve(args[1]??'.local/rooms.json'),'utf8')) as [string,Room][];
  records=rooms.filter(([,r])=>r.record?.status==='completed').map(([,r])=>aiMatchExport(r));
 }else records=args.map(file=>JSON.parse(readFileSync(resolve(file),'utf8')));
 console.log(JSON.stringify(saveDataset(records,root),null,2));
}else if(operation==='index'){
 const version=args[0];loadDataset(root,version);const result=await indexDataset(root,version);
 if(args.includes('--activate'))activateDataset(root,version);
 console.log(JSON.stringify({version,...result,activated:args.includes('--activate')},null,2));
}else if(operation==='list'){
 const directory=join(root,'datasets');console.log(JSON.stringify(existsSync(directory)?readdirSync(directory).map(version=>loadDataset(root,version)):[],null,2));
}else throw new Error('사용법: npm run ai:dataset -- build --rooms [.local/rooms.json] | build <대국기록.json...> | index <버전> [--activate] | list');
