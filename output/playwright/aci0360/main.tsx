import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import {DoctorWorkspacePanel} from "../../../apps/doctor-web/src/pages/DoctorWorkspacePanel";
import {ClinicalScribeCapturePage} from "../../../apps/doctor-web/src/ClinicalScribeCapturePage";
import "../../../apps/doctor-web/src/styles.css";
if (!import.meta.env.DEV) throw new Error("Synthetic walkthrough must not run in production");
function Fixture(){const [id,setId]=useState("synthetic-visit-a"); return location.pathname==="/scribe-capture" ? <ClinicalScribeCapturePage/> : <><p>仅本地合成走查 · 非临床验收</p><button onClick={()=>setId(id==="synthetic-visit-a" ? "synthetic-visit-b":"synthetic-visit-a")}>模拟切换下一位患者</button><DoctorWorkspacePanel encounter={{id,patientId:id+"-patient",status:"in-progress",startedAt:new Date().toISOString()}}/></>;}
createRoot(document.getElementById("root")!).render(<Fixture/>);
