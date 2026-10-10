async (page)=>{
 const ensure=(v,m)=>{if(!v)throw Error(m);};
 ensure(await page.getByText('采音已中断',{exact:true}).isVisible(),'Reconnect cannot resume automatically');
 await page.getByRole('button',{name:'▶ 继续',exact:true}).click();
 await page.getByRole('button',{name:'⏸ 暂停',exact:true}).waitFor();
 await page.screenshot({path:'output/playwright/aci0360/evidence/explicit-resume.png',fullPage:true});
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'撤回同意',exact:true}).click();
 await page.getByText('同意已撤回',{exact:true}).waitFor();
 ensure(await page.getByRole('textbox',{name:'主诉与现病史',exact:true}).inputValue()==='合成乙医生原文','Withdrawal must preserve manual note');
 await page.screenshot({path:'output/playwright/aci0360/evidence/withdraw-consent.png',fullPage:true});
 return {classification:'SYNTHETIC_TEST_ONLY',reconnect_without_automatic_recording:'PASS',explicit_resume:'PASS',withdraw_preserves_manual_note:'PASS',counts:await (await page.request.get('http://127.0.0.1:5180/fixture/metadata')).json()};
}
