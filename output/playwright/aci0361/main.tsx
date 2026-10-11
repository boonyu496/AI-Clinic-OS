import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {DoctorWorkspacePanel} from "../../../apps/doctor-web/src/pages/DoctorWorkspacePanel";
import {ClinicalScribeCapturePage} from "../../../apps/doctor-web/src/ClinicalScribeCapturePage";
import "../../../apps/doctor-web/src/styles.css";
if(!import.meta.env.DEV)throw Error("Synthetic fixture is not a production entry");
// Synthetic oscillator stream: no hardware microphone, real MediaRecorder/WAV conversion.
if(location.pathname==="/scribe-capture")Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async()=>{const ctx=new AudioContext();const oscillator=ctx.createOscillator();const destination=ctx.createMediaStreamDestination();oscillator.frequency.value=440;oscillator.connect(destination);oscillator.start();await ctx.resume();return destination.stream;}}});
function Fixture(){const [id,setId]=useState("synthetic-visit-a");return location.pathname==="/scribe-capture"?<ClinicalScribeCapturePage/>:<><p>仅本地合成走查 · 非临床验收 · FHIR/音频存储/ASR/LLM为测试适配器</p><button onClick={()=>setId("synthetic-visit-a")}>合成新接诊甲</button><button onClick={()=>setId("synthetic-visit-b")}>合成旧正式病历乙</button><DoctorWorkspacePanel onOpenQuickVisit={()=>setId("synthetic-new-"+crypto.randomUUID())} encounter={{id,patientId:id+"-patient",status:"in-progress",startedAt:id==="synthetic-visit-b"?"2026-09-21T00:00:00.000Z":new Date().toISOString()}}/></>}
createRoot(document.getElementById("root")!).render(<Fixture/>);
