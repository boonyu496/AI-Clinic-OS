async (page) => {
  const tasks = Array.from({length:145}, (_,i)=>({id:`task-${i}`,kind:'WAITING_INTAKE',sourceKind:'ENCOUNTER',sourceId:`enc-${i}`,encounterId:`enc-${i}`,patientId:`pat-${i}`,openedAt:'2026-10-08T00:00:00Z'}));
  const board={contractVersion:'aci0183-today-board-v2',clinicTimezone:'Asia/Shanghai',sourceOfTruth:'PROJECTION_NOT_SYSTEM_OF_RECORD',businessDate:'2026-10-08',counts:{waitingIntake:145,noteUnsigned:0,rxUnsigned:0,chargePending:0,dispensePending:0,followUp:0,exceptions:0},buckets:{waitingIntake:tasks,noteUnsigned:[],rxUnsigned:[],chargePending:[],dispensePending:[],followUp:[],exceptions:[]}};
  let failed=false, recovered=false;
  await page.addInitScript(()=>{window.__aci0319Batches=[];});
  await page.unroute('**/api/**');
  await page.route(/^http:\/\/127\.0\.0\.1:5197\/api\//,async(route)=>{
    const url=new URL(route.request().url());
    const respond=(status,json)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(json)});
    if(url.pathname.endsWith('/staff-identity/sessions/current')) return respond(200,{data:{sessionId:'controlled-session',status:'ACTIVE',workspaceRole:'DOCTOR',tenantId:'tenant-a',clinicId:'clinic-a',operatorDisplayName:'受控审核医师'}});
    if(url.pathname.endsWith('/ops/today-board')) return respond(200,{data:{board}});
    if(url.pathname.endsWith('/doctor-workspace/visit-headers')) {
      const ids=route.request().postDataJSON().encounterIds;
      await page.evaluate(ids=>window.__aci0319Batches.push(ids),ids);
      if(ids[0]==='enc-30'&&!failed){failed=true;return respond(503,{error:{code:'CONTROLLED_DEPENDENCY_UNAVAILABLE',message:'受控姓名批读失败',retryable:true}});}
      if(ids[0]==='enc-30'&&failed)recovered=true;
      return respond(200,{data:{headers:ids.map(id=>({encounterId:id,patient:{id:id.replace('enc-','pat-'),displayName:'受控患者 '+id.slice(4),identityConfirmation:'not-recorded'},encounter:{id,patientId:id.replace('enc-','pat-'),status:'in-progress',startedAt:'2026-10-08T00:00:00Z'}}))}});
    }
    if(url.pathname.endsWith('/health/ready')) return respond(200,{status:'ready',checks:{clinicalPlatform:'configured'}});
    return respond(503,{error:{code:'CONTROLLED_UNCONFIGURED',message:'受控夹具未配置此能力',retryable:false}});
  });
  await page.setViewportSize({width:1440,height:1080});
  await page.goto('http://127.0.0.1:5197/');
  await page.getByRole('heading',{name:'早上好，受控审核医师'}).waitFor();
  await page.getByRole('button',{name:'重新读取姓名'}).waitFor();
  return {evidence_grade:'REAL_CHROME_UI_WITH_CONTROLLED_API_FIXTURES',failed,recovered,batches:await page.evaluate(()=>window.__aci0319Batches.map(x=>x.length))};
}
