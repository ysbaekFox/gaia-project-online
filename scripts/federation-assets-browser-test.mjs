/** Isolated component fixture: no room API, persistence or live game changes. */
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'vite';
import {chromium,expect} from '@playwright/test';
const entry='/__federation-preview.tsx';
const source=`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PlayerPanel} from '/src/PlayerPanel.tsx';
import {ResearchBoard} from '/src/ResearchBoard.tsx';
import {ActionButton} from '/src/MainControls.tsx';
import {executeGameAction} from '/src/game/actions.ts';
import '/src/style.css';
import fixture from '/tests/fixtures/ai-federation/decision-159.json';
const s=structuredClone(fixture.state),id='p4';
s.main.pending=[];s.main.postAction=false;s.action.pendingPower=[];
const p=s.players.find(p=>p.id===id);p.resources.knowledge=10;p.research.terraforming=4;
s.main.federationTokens[id]=[{id:'gold-ore',green:true,source:'federation'}];
s.main.federationTokens.p1=['knowledge','credits','qic','tokens','vp','gleens','gold-vp','gold-tech','gold-mine','gold-terraform','gold-credits','gold-ore','gold-tokens','gold-knowledge'].flatMap(id=>[true,false].map(green=>({id,green:id==='vp'?false:green,source:'federation'})));
function Demo(){const [game,setGame]=useState(s);const player=game.players.find(p=>p.id===id);
 const action={type:'RESEARCH',track:'terraforming',playerId:id,turn:game.action.turn,revision:game.main.revision,holdTurn:true};
 const rescore={...action,type:'CHOOSE_RESCORE',index:0};
 return <main style={{padding:24}}><p>연방 토큰 화면 검증용 상태</p>
 <PlayerPanel game={game} actions={[]} activePlayer={player} onAction={()=>{}}/>
 <button id="advance" disabled={player.research.terraforming===5} onClick={()=>setGame(executeGameAction(game,action))}>테라포밍 5 연구</button>
 <div id="rescore"><ActionButton game={game} action={rescore} onAction={()=>{}}/></div>
 <ResearchBoard game={game} actions={[]} onAction={()=>{}}/>
 </main>;
}createRoot(document.getElementById('root')).render(<Demo/>);
`;
let browser,server;const errors=[];const out='test-results/federation-assets';mkdirSync(out,{recursive:true});
try{
 server=await createServer({configFile:false,server:{host:'127.0.0.1',port:4188,strictPort:true},plugins:[{name:'federation-preview',resolveId(id){if(id===entry)return entry;},load(id){if(id===entry)return source;},configureServer(s){s.middlewares.use('/__federation-test',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`);});}}]});await server.listen();
 const channel=!existsSync(chromium.executablePath())&&existsSync('/Applications/Google Chrome.app')?'chrome':undefined;
 browser=await chromium.launch({headless:true,...(channel?{channel}:{})});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${server.resolvedUrls.local[0]}__federation-test`);
 const ore=page.locator('[data-federation-owner="p4"][data-owned-federation="gold-ore"] img');
 await expect(ore).toHaveAttribute('src',/\/ore_qic\.png/);
 await expect(page.locator('.federation-face')).toHaveCount(0);
 await expect(page.locator('[data-owned-federation="gleens"][data-green="true"] img')).toHaveAttribute('src',/\/gleens\.png/);
 await expect(page.locator('[data-owned-federation="gleens"][data-green="false"] img')).toHaveAttribute('src',/\/gleens_back\.png/);
 await expect(page.locator('[data-reserved-federation]')).toHaveCount(1);
 await page.screenshot({path:`${out}/desktop-front.png`,fullPage:true});
 await page.locator('#advance').click();
 await expect(ore).toHaveAttribute('src',/\/ore_qic_back\.png/);
 await expect(page.locator('#rescore img')).toHaveAttribute('src',/\/ore_qic_back\.png/);
 await expect(page.locator('[data-reserved-federation]')).toHaveCount(0);
 assert.equal(await ore.evaluate(el=>getComputedStyle(el).filter),'none');
 assert.ok(await page.locator('.owned-federation-token img').evaluateAll(images=>images.every(i=>i.complete&&i.naturalWidth>0)));
 await page.screenshot({path:`${out}/desktop-back.png`,fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${out}/mobile-back.png`,fullPage:true});
 assert.ok(await page.locator('.owned-federation-token img').evaluateAll(images=>images.every(i=>i.complete&&i.naturalWidth>0)));
 assert.deepEqual(errors,[]);writeFileSync(`${out}/result.json`,JSON.stringify({status:'passed',viewports:[[1440,1000],[390,844]],checks:['new fronts/backs and Gleens loaded','engine research flips owned token','rescore uses saved face','research reward removed after claim','actual back has no grayscale filter'],errors},null,2)+'\n');console.log('PASS federation token browser test');
}catch(error){writeFileSync(`${out}/result.json`,JSON.stringify({status:'failed',error:String(error),errors},null,2)+'\n');throw error;}finally{await browser?.close();await server?.close();}
