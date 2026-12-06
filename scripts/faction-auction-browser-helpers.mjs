import {expect} from '@playwright/test';
export async function finishSoloAuction(page,factions={}){
 for(let i=0;i<40;i++){
  const auction=page.getByRole('main',{name:'종족 비딩',exact:true});if(!await auction.count())return;
  const pass=auction.getByRole('button',{name:'패스',exact:true});
  const active=auction.locator('.auction-seats [aria-current]');const previous=await active.getAttribute('data-auction-player');const choicesBefore=await auction.locator('[data-faction-choice]:enabled').count();
  if(await pass.isEnabled().catch(()=>false))await pass.click();else await (factions[previous]?auction.locator(`[data-faction-choice="${factions[previous]}"]:enabled`):auction.locator('[data-faction-choice]:enabled').first()).click();
  await auction.getByRole('button',{name:await pass.isEnabled().catch(()=>false)?'패스 확인':'종족 선택 확인',exact:true}).click();
  await expect.poll(async()=>!await auction.count()||await active.getAttribute('data-auction-player')!==previous||await auction.locator('[data-faction-choice]:enabled').count()!==choicesBefore).toBe(true);
 }
 throw new Error('Auction did not finish');
}
