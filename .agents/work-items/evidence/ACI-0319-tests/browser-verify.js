async (page) => {
  await page.getByRole('button',{name:'重新读取姓名'}).waitFor({state:'hidden'});
  const batches=await page.evaluate(()=>window.__aci0319Batches.map(x=>x.length));
  if(JSON.stringify(batches)!==JSON.stringify([30,30,30,30,25,30]))throw new Error('Unexpected batch fanout '+JSON.stringify(batches));
  await page.getByRole('heading',{name:'早上好，受控审核医师'}).waitFor();
  await page.screenshot({path:'output/playwright/aci0319-w07/after-retry.png',fullPage:false});
  const storage=await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}));
  if(storage.includes('受控审核医师')||storage.includes('受控患者'))throw new Error('Sensitive display data persisted');
  await page.reload();
  await page.getByRole('heading',{name:'早上好，受控审核医师'}).waitFor();
  await page.getByText('受控患者 0',{exact:true}).first().waitFor();
  const afterReload=await page.evaluate(()=>window.__aci0319Batches.map(x=>x.length));
  if(JSON.stringify(afterReload)!==JSON.stringify([30,30,30,30,25]))throw new Error('Reload did not restore bounded full read '+JSON.stringify(afterReload));
  return {result:'PASS',evidence_grade:'REAL_CHROME_UI_CONTROLLED_API_NOT_REAL_IDP_OR_FHIR',tasks:145,first_and_retry_batches:batches,reload_batches:afterReload,reviewed_staff_name:true,patient_names_recovered:true,browser_sensitive_storage:false};
}
