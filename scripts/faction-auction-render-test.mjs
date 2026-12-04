import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {FactionAuctionPanel} from '../test-results/auction-ui/FactionAuctionPanel.js';
import {createGameSetup} from '../src/game/setup.ts';
import {beginFactionAuction} from '../src/game/faction-auction.ts';
for(const rulesMode of ['base','lost-fleet'])for(const playerCount of [2,3,4]){
 const game=beginFactionAuction(createGameSetup({rulesMode,playerCount,seed:'auction-public-setup'})),before=JSON.stringify(game);
 const restricted=renderToStaticMarkup(createElement(FactionAuctionPanel,{game,canInteract:true,canSave:false,onAction:()=>{},onSave:()=>{},error:''}));assert.ok(!restricted.includes('Game State 저장'));
 const html=renderToStaticMarkup(createElement(FactionAuctionPanel,{game,canInteract:true,onAction:()=>assert.fail('Rendering must not execute actions'),onSave:()=>{},error:''}));
 for(const id of game.round.availableBoosters)assert.ok(html.includes(`data-available-booster="${id}"`),id);
 for(const id of game.main.roundScoring)assert.ok(html.includes(`data-tile-id="${id}"`),id);
 for(const id of game.main.finalScoring)assert.ok(html.includes(`data-final-id="${id}"`),id);
 for(const slot of game.main.technologySlots)assert.ok(html.includes(`${slot.ship?'data-ship-technology':slot.advanced&&!slot.track?'data-extra-technology':'data-technology-id'}="${slot.id}"`),slot.id);
 for(const [id,remaining] of Object.entries(game.main.federationSupply))if(remaining)assert.ok(html.includes(`data-quick-federation="${id}"`),id);
 assert.ok(html.includes(`data-reserved-federation="${game.main.reservedFederation}"`));
 for(const id of game.main.artifacts)assert.ok(html.includes(`data-ship-artifact="${id}"`),id);
 const ships=game.map.sectors.filter(s=>s.kind==='Interspace'&&['rebellion','eclipse','tfmars','twilight'].includes(s.id));
 assert.equal((html.match(/data-ship-board=/g)||[]).length,ships.length);
 for(const ship of ships)assert.ok(html.includes(`data-ship-board="${ship.id}"`));
 for(const p of game.players)assert.ok(html.includes(`data-candidate-start="${p.factionId}"`));
 assert.equal(html.includes('auction-tab-ships'),rulesMode==='lost-fleet');
 assert.ok(!html.includes('data-available="true"'),'No public action can execute during bidding');
 assert.ok(!html.includes('data-research-player='),'No provisional faction assigned to a seat');
 assert.ok(!html.includes('data-shuttle-owner='),'No provisional shuttle assigned to a seat');
 assert.equal(JSON.stringify(game),before);
 console.log(`PASS auction setup visibility ${rulesMode}/${playerCount}: all drawn tiles, ships, supplies, candidate starts; read-only`);
}
