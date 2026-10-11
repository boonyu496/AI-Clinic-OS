// Local-only synthetic fixture. No production entry, external provider or patient data.
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {fileURLToPath,pathToFileURL} from "node:url";
import path from "node:path";
import {buildApp} from "../../../services/integration/src/app.js";
import {PostgresSqlDatabase,PostgresEncounterNoteRepository} from "../../../services/integration/src/database/encounter-note-repository.js";
import {PostgresClinicalRecordAuditRepository} from '../../../services/integration/src/database/clinical-record-audit-repository.js';
import {PostgresClinicalScribeRepository} from "../../../services/integration/src/database/clinical-scribe-repository.js";
import {PostgresClinicalScribeCaptureRepository} from "../../../services/integration/src/database/clinical-scribe-capture-repository.js";
import {PostgresClinicalScribeTranscriptRepository} from "../../../services/integration/src/database/clinical-scribe-transcript-repository.js";
import {InMemoryEncryptedClinicalScribeStorage} from "../../../services/integration/src/adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import {FixedClinicalScribeConsentMaterialProvider} from "../../../services/integration/src/adapters/construction/fixed-clinical-scribe-consent-material.js";
import {consentMaterialContentHash} from "../../../services/integration/src/domain/clinical-scribe.js";
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../../..");
const fromIntegration=createRequire(path.join(repo,"services/integration/package.json"));
const fromDoctor=createRequire(path.join(repo,"apps/doctor-web/package.json"));
const {Pool}=fromIntegration("pg");
const {createServer:createVite}=await import(pathToFileURL(fromDoctor.resolve("vite")).href);
const {default:react}=await import(pathToFileURL(fromDoctor.resolve("@vitejs/plugin-react")).href);
const schema="aci0361_browser_"+randomUUID().replaceAll("-","");
const connectionString="postgresql://fixture@127.0.0.1:55472/postgres";
const pool=new Pool({connectionString,max:4}); await pool.query(`CREATE SCHEMA ${schema}`);
const scoped=new Pool({connectionString,max:4,options:`-c search_path=${schema}`}), db=new PostgresSqlDatabase(scoped);
for(const name of ["0002_create_encounter_note_draft.sql","0011_create_note_confirmation_correction.sql","0012_create_clinical_scribe_session.sql","0013_create_clinical_scribe_transcript.sql","0019_create_staff_identity_lifecycle.sql","0031_clinic_scribe_runtime_custody.sql","0032_platform_provider_secret_and_clinic_capability.sql","0038_platform_tenant_clinic_lifecycle.sql","0039_platform_scribe_security_remediation.sql","0040_clinical_scribe_repeat_sessions.sql","0042_clinical_scribe_remote_capture.sql","0074_clinical_scribe_device_active_encounter.sql","0075_clinical_scribe_binding_safety.sql","0076_clinical_scribe_visit_segments.sql"]) await db.query(await readFile(path.join(repo,"services/integration/migrations",name),"utf8"),[]);
const encounter=(id:string)=>({id,patientId:id+"-patient",status:"in-progress",startedAt:id==="synthetic-visit-b"?"2026-09-21T00:00:00.000Z":new Date().toISOString()});
const principal={id:"synthetic-doctor",roleAssignments:[{role:"DOCTOR",tenantId:"tenant-local",clinicId:"clinic-local",active:true}],clinicMemberships:[{tenantId:"tenant-local",clinicId:"clinic-local",active:true}],clinicalQualifications:[{type:"PHYSICIAN",tenantId:"tenant-local",clinicId:"clinic-local",active:true}]};
const text="合成测试：已告知用途、暂停/停止/撤回，拒绝不影响接诊。";
let segmentNo=0, failNext=false;
const app=buildApp({logger:false,clinicalGateway:{getEncounter:async(_ctx:any,id:string)=>encounter(id),syncFormalNote:async(input:any)=>({documentReferenceId:"synthetic-doc-"+input.encounterId,status:"current",docStatus:"amended"})} as any,principalResolver:{resolve:async()=>principal} as any,
  clinicalRecordAuditRepository:new PostgresClinicalRecordAuditRepository(db),clinicalAuditOperationKey:'abababababababababababababababababababababababababababababababab',clinicalScribeRepository:new PostgresClinicalScribeRepository(db),clinicalScribeCaptureRepository:new PostgresClinicalScribeCaptureRepository(db,"ab".repeat(32)),clinicalScribeTranscriptRepository:new PostgresClinicalScribeTranscriptRepository(db),encounterNoteRepository:new PostgresEncounterNoteRepository(db),clinicalScribeAudioStorage:new InMemoryEncryptedClinicalScribeStorage(),clinicalScribeConsentMaterialProvider:new FixedClinicalScribeConsentMaterialProvider({version:"synthetic-v1",displayText:text,contentSha256:consentMaterialContentHash(text),approvedAt:"2026-09-16T00:00:00Z",status:"APPROVED",syntheticTestOnly:true}),
  asrBatchTranscriptionProvider:{classification:"SYNTHETIC_TEST_ONLY",transcribeBatch:async()=>({provider:"SYNTHETIC_TEST_ONLY",model:"fixture",modelVersion:"1",language:"zh-CN",segments:[{startMs:0,endMs:1000,text:"合成问诊内容",confidence:0.98,uncertainty:"NONE"}]})} as any,
  scribeNoteDraftGenerator:{classification:"SYNTHETIC_TEST_ONLY",generate:async(input:any)=>({formalState:"DRAFT_AI_GENERATED",draftOnly:true,provider:"SYNTHETIC_TEST_ONLY",model:"fixture",modelVersion:"1",fields:[{field:"CHIEF_COMPLAINT",text:["合成主诉：咳嗽两天","合成补充：夜间更明显","合成查体：呼吸平稳"][segmentNo++ % 3],sourceSpanIds:[input.spans[0].id],uncertaintyPreserved:true}]})} as any});
await new PostgresEncounterNoteRepository(db).saveDraft({context:{tenantId:"tenant-local",clinicId:"clinic-local",correlationId:"synthetic-seed"},encounterId:"synthetic-visit-b",patientId:"synthetic-visit-b-patient",authorId:principal.id,idempotencyKey:"synthetic-seed-save",draft:{subjective:"合成既有正式正文",assessment:"合成医生评估",plan:"合成医生计划"},correlationId:"synthetic-seed"});
await new PostgresEncounterNoteRepository(db).confirmNote({context:{tenantId:"tenant-local",clinicId:"clinic-local",correlationId:"synthetic-seed"},encounterId:"synthetic-visit-b",patientId:"synthetic-visit-b-patient",actorId:principal.id,idempotencyKey:"synthetic-seed-confirm",correlationId:"synthetic-seed"});
const diagnosticErrors: Array<{code?:string;message:string}>=[];
app.addHook("onError",async(_request,_reply,error)=>{diagnosticErrors.push({code:(error as any).code,message:error.message});});
const bridge=createServer(async(req,res)=>{
  const url=req.url??"/";res.setHeader("content-type","application/json");
  if(url==="/fixture/errors"){res.end(JSON.stringify({classification:"SYNTHETIC_TEST_ONLY",errors:diagnosticErrors}));return;}
  if(url==="/fixture/fail-next-note"){failNext=true;res.end('{"ok":true}');return;}
  if(url==="/fixture/metadata"){const counts=await db.query(`SELECT (SELECT count(*)::int FROM clinical_scribe_session) AS sessions,(SELECT count(*)::int FROM clinical_scribe_working_note_draft) AS drafts,(SELECT count(*)::int FROM encounter_note_draft) AS notes,(SELECT COALESCE(sum(jsonb_array_length(scribe_sources)),0)::int FROM encounter_note_draft) AS sources` ,[]);res.end(JSON.stringify(counts.rows[0]));return;}
  if(url.endsWith("/workspace")){const id=url.split("/")[3];res.end(JSON.stringify({data:{workspace:{patient:{id:id+"-patient",displayName:id.endsWith("a")?"合成患者甲":"合成患者乙",identityConfirmation:"recorded"},currentEncounter:encounter(id),clinicId:"clinic-local",history:[]}}}));return;}
  if(failNext&&req.method==="PUT"&&url.endsWith("/note-draft")){failNext=false;res.statusCode=503;res.end(JSON.stringify({error:{code:"SYNTHETIC_SAVE_FAILURE",message:"合成保存失败"}}));return;}
  const chunks=[];for await(const c of req)chunks.push(c);const payload=Buffer.concat(chunks).toString();
  const headers={...req.headers};delete headers.host;delete headers["content-length"];
  const result=await app.inject({method:req.method as any,url,headers:headers as any,...(payload?{payload}:{})});res.statusCode=result.statusCode;res.end(result.body);
});
await new Promise<void>(r=>bridge.listen(3611,"127.0.0.1",r));
const vite=await createVite({configFile:false,root:path.join(repo,"output/playwright/aci0361"),plugins:[react()],resolve:{alias:{react:path.dirname(fromDoctor.resolve("react/package.json")),"react-dom":path.dirname(fromDoctor.resolve("react-dom/package.json"))}},server:{host:"127.0.0.1",port:5181,strictPort:true,fs:{allow:[repo]},proxy:{"/api":{target:"http://127.0.0.1:3611",rewrite:(p:string)=>p.replace(/^\/api/,"")},"/fixture":{target:"http://127.0.0.1:3611"}}}});await vite.listen();
console.log(JSON.stringify({classification:"SYNTHETIC_TEST_ONLY",url:"http://127.0.0.1:5181",schema,real_postgresql:true,external_provider:false}));
const close=async()=>{await vite.close();bridge.close();await app.close();await scoped.end();if(!/^aci0361_browser_[a-f0-9]{32}$/.test(schema))throw Error("Unsafe schema");await pool.query(`DROP SCHEMA ${schema} CASCADE`);await pool.end();process.exit(0);};process.once("SIGINT",close);process.once("SIGTERM",close);
