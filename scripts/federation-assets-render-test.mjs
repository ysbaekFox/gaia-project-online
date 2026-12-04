import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {runnerImport} from 'vite';
import {executeGameAction} from '../src/game/actions.ts';
const load=async name=>(await runnerImport(`./src/${name}`,{configFile:false})).module;
{
 const {PlayerPanel}=await load('PlayerPanel.tsx');
 const {ActionButton}=await load('MainControls.tsx');
 const {ResearchBoard}=await load('ResearchBoard.tsx');
 const {FleetBoard}=await load('FleetBoard.tsx');
 const {QuickBoardActions}=await load('QuickBoardActions.tsx');
 const {fleetTokenImage}=await load('assets.ts');
 const {federationFile}=await load('game/federation-assets.ts');
 let s=JSON.parse(readFileSync('tests/fixtures/ai-federation/decision-159.json')).state;
 const id='p4',p=s.players.find(p=>p.id===id);s.main.pending=[];s.main.postAction=false;s.action.pendingPower=[];p.resources.knowledge=10;p.research.terraforming=4;
 const gold=['gold-vp','gold-tech','gold-mine','gold-terraform','gold-credits','gold-ore','gold-tokens','gold-knowledge'];
 const ids=['knowledge','ore','credits','qic','tokens','vp','gleens',...gold];
 s.main.federationTokens.p1=ids.flatMap(id=>[true,false].map(green=>({id,green,source:'federation'})));
 s.main.federationTokens[id]=[{id:'gold-ore',green:true,source:'federation'}];
 const render=game=>renderToStaticMarkup(createElement(PlayerPanel,{game,actions:[],onAction:()=>{}}));
 const before=render(s);for(const token of ids)for(const green of [true,false]){const url=fleetTokenImage(federationFile(token,green));assert.ok(url&&before.includes(url),`${token}/${green}`);}
 const ships=['rebellion','eclipse','tfmars','twilight'];
 gold.forEach((token,index)=>s.main.federationSupply[`${ships[index%4]}:${token}`]=1);
 for(const Component of [FleetBoard,QuickBoardActions]){
  const html=renderToStaticMarkup(createElement(Component,{game:s,actions:[],onAction:()=>{}}));
  for(const token of gold)assert.ok(html.includes(fleetTokenImage(federationFile(token))),`${Component.name}/${token}`);
 }
 assert.ok(!before.includes('federation-face'));
 const board=game=>renderToStaticMarkup(createElement(ResearchBoard,{game,actions:[],onAction:()=>{}}));
 assert.ok(board(s).includes('data-reserved-federation'));
 s=executeGameAction(s,{type:'RESEARCH',track:'terraforming',playerId:id,turn:s.action.turn,revision:s.main.revision,holdTurn:true});
 assert.equal(s.main.federationTokens[id][0].green,false);
 const after=render(s);assert.ok(after.includes(fleetTokenImage(federationFile('gold-ore',false))));assert.ok(!board(s).includes('data-reserved-federation'));
 const button=renderToStaticMarkup(createElement(ActionButton,{game:s,action:{type:'CHOOSE_RESCORE',index:0,playerId:id,turn:s.action.turn,revision:s.main.revision},onAction:()=>{}}));
 assert.ok(button.includes(fleetTokenImage(federationFile('gold-ore',false))));
 assert.ok(after.includes('data-face-art="true"'));
 mkdirSync('test-results/federation-assets',{recursive:true});writeFileSync('test-results/federation-assets/render-result.json',JSON.stringify({status:'passed',checks:['30 base/fleet front/back images resolve through Vite','owned tokens use saved face without visible face text','all eight fleet fronts appear on fleet and quick boards','engine research flips fleet token','rescore renders actual fleet back','research reserve disappears after claim'],browser:'separate check: result.json'},null,2)+'\n');
 console.log('PASS federation asset rendering + engine face transition');
}
