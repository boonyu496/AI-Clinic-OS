async (page) => {
 const ensure=(v,m)=>{if(!v)throw Error(m);};
 const counts=async()=>await (await page.request.get('http://127.0.0.1:5180/fixture/metadata')).json();
 const waitSources=async(n)=>{for(let i=0;i<40;i++){if((await counts()).sources===n)return;await page.waitForTimeout(250);}throw Error('Source count did not reach '+n);};
 const field=page.getByRole('textbox',{name:'主诉与现病史',exact:true});
 const adopt=()=>page.getByRole('button',{name:/^✓ (采纳至|追加到)病历草稿$/});
 await page.request.get('http://127.0.0.1:5180/fixture/fail-next-note');
 await adopt().click();
 await page.getByText(/采纳内容已填入，但草稿保存失败/).waitFor();
 ensure((await field.inputValue()).startsWith('合成医生原文'),'Failed save must preserve clinician text');
 ensure((await counts()).sources===0,'Failed save cannot persist source');
 await page.getByRole('button',{name:'保存医生草稿',exact:true}).click();
 await waitSources(1);
 for(const n of [2,3,1]){
  await page.getByRole('button',{name:`核对第 ${n} 段提炼`,exact:true}).click();
  await adopt().click();await waitSources({2:2,3:3,1:4}[n]);
 }
 ensure((await field.inputValue()).startsWith('合成医生原文'),'Append must preserve original');
 await field.fill('合成医生已核改；以上分段已核对');
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/note-draft')&&r.request().method()==='PUT'&&r.status()===200),page.getByRole('button',{name:'保存医生草稿',exact:true}).click()]);
 await page.reload();
 await page.getByRole('heading',{name:'合成患者甲',exact:true}).waitFor();
 await page.getByText('本次问诊记录（最近 4 段）',{exact:true}).waitFor();
 ensure((await field.inputValue())==='合成医生已核改；以上分段已核对','Reload must preserve edited note');
 await page.getByText('本次问诊记录（最近 4 段）',{exact:true}).click();
 await page.getByRole('button',{name:'核对第 4 段提炼',exact:true}).click();
 await adopt().click();await page.waitForTimeout(1000);
 ensure((await field.inputValue())==='合成医生已核改；以上分段已核对','Persistent marker must prevent reinsert');
 ensure((await counts()).sources===4,'Repeated adoption cannot add duplicate source');
 await page.screenshot({path:'output/playwright/aci0360/evidence/reload-dedup.png',fullPage:true});
 await page.getByRole('button',{name:'模拟切换下一位患者',exact:true}).click();
 await page.getByRole('heading',{name:'合成患者乙',exact:true}).waitFor();
 await page.getByRole('checkbox',{name:'已核对当前患者（合成患者乙）',exact:true}).waitFor();
 ensure(!await page.getByRole('checkbox',{name:'已核对当前患者（合成患者乙）',exact:true}).isChecked(),'Patient switch must clear confirmation');
 ensure((await field.inputValue())==='','Patient switch must clear prior note');
 ensure(await page.getByRole('button',{name:'开始问诊录音',exact:true}).isDisabled(),'No automatic next-patient recording');
 await page.screenshot({path:'output/playwright/aci0360/evidence/patient-switch.png',fullPage:true});
 return {classification:'SYNTHETIC_TEST_ONLY',save_failure_retry:'PASS',out_of_order_append:'PASS',reload_persistent_dedup:'PASS',patient_switch_reset:'PASS',counts:await counts()};
}
