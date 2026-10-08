import React,{useState} from'react';import{createRoot}from'react-dom/client';
import{EncounterDiagnosisPanel}from'/@fs/C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/apps/doctor-web/src/workspace/EncounterDiagnosisPanel.tsx';
import'/@fs/C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/apps/doctor-web/src/styles.css';
function Harness(){const[encounter,setEncounter]=useState('enc-a');const[reads,setReads]=useState(0);return <><p>受控浏览器：真实诊断组件与typed client，mock HTTP/合成就诊；非真实FHIR签署、患者或生产验证。</p><button onClick={()=>setEncounter('enc-b')}>切换到就诊B</button><p data-testid="visit">当前合成就诊：{encounter}</p><p data-testid="readbacks">结果回读：{reads}</p><EncounterDiagnosisPanel encounterId={encounter} currentConfirmedConditions={[]} onConditionConfirmed={()=>setReads(v=>v+1)}/></>}
createRoot(document.getElementById('root')!).render(<Harness/>);
