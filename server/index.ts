import {accountStorePath} from './accounts.ts';
import {createRoomServer} from './app.ts';
import {loadAiProfile,loadAiRuntime} from './ai-profile.ts';
const port=Number(process.env.PORT??3001),host=process.env.HOST??'0.0.0.0';
const server=createRoomServer({...(process.env.ROOM_STORE?{file:process.env.ROOM_STORE}:{}),aiProfile:loadAiProfile(),...loadAiRuntime()});
server.listen(port,host,()=>{console.log(`Gaia rooms: http://${host}:${port}`);console.log(`Account store: ${accountStorePath()}`);});
server.on('error',error=>{console.error(error.message);process.exitCode=1;});
