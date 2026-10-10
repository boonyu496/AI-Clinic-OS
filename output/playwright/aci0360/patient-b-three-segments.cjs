async (page) => {
  const ensure=(value,message)=>{if(!value)throw new Error(message);};
  await page.getByRole("textbox",{name:"主诉与现病史",exact:true}).fill("合成乙医生原文");
  await page.getByRole("button",{name:"保存医生草稿",exact:true}).click();
  await page.getByRole("checkbox",{name:"已核对当前患者（合成患者乙）",exact:true}).check();
  await page.getByRole("checkbox",{name:"已完成告知并取得本次明确同意",exact:true}).check();
  const events=[];
  for(let round=1;round<=3;round++){
    const start=page.getByRole("button",{name:/^(开始问诊录音|续问诊录音)$/,exact:true});
    ensure(await start.isEnabled(),"Continuation must not require adoption");
    await start.click();
    await page.getByRole("button",{name:"⏸ 暂停",exact:true}).waitFor({state:"visible"});
    await page.waitForTimeout(1800);
    if(round===1){
      await page.getByRole("button",{name:"⏸ 暂停",exact:true}).click();
      await page.getByRole("button",{name:"▶ 继续",exact:true}).waitFor({state:"visible"});
      await page.waitForTimeout(1200);
      await page.getByRole("button",{name:"▶ 继续",exact:true}).click();
      await page.getByRole("button",{name:"⏸ 暂停",exact:true}).waitFor({state:"visible"});
      await page.waitForTimeout(1200);
    }
    await page.getByRole("button",{name:"⏹ 结束本段并提炼",exact:true}).click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>/^(✓ 采纳至病历草稿|✓ 追加到病历草稿)$/.test(b.textContent.trim())&&!b.disabled),null,{timeout:15000});
    ensure(await page.getByRole("button",{name:"续问诊录音",exact:true}).isEnabled(),"Next segment must be available before adoption");
    ensure(await page.getByRole("textbox",{name:"主诉与现病史",exact:true}).inputValue()==="合成乙医生原文","Extraction must not auto-adopt");
    events.push({round,result:"PASS",automatic_adoption:false});
    await page.screenshot({path:`output/playwright/aci0360/evidence/segment-${round}.png`,fullPage:true});
  }
  return {classification:"SYNTHETIC_TEST_ONLY",events,counts:await (await page.request.get("http://127.0.0.1:5180/fixture/metadata")).json()};
}
