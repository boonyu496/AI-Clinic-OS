// Controlled synthetic fixture diagnostics only; never points at a runtime schema.
import {createRequire} from 'node:module';import path from 'node:path';
import {PostgresSqlDatabase} from '../../../services/integration/src/database/encounter-note-repository.js';
import {PostgresClinicalScribeCaptureRepository} from '../../../services/integration/src/database/clinical-scribe-capture-repository.js';
const {Pool}=createRequire(path.resolve('services/integration/package.json'))('pg');
const pool=new Pool({connectionString:'postgresql://chenyu@127.0.0.1:55458/postgres',options:'-c search_path=aci0360_browser_325ef48122e54ceda4db6a90d1be8766'});
try{
 const r=(await pool.query("SELECT * FROM clinical_scribe_capture_run ORDER BY updated_at DESC LIMIT 1")).rows[0];
 const repository=new PostgresClinicalScribeCaptureRepository(new PostgresSqlDatabase(pool),'ab'.repeat(32));
 const result=await repository.heartbeat({context:{tenantId:'tenant-local',clinicId:'clinic-local'},actor:{id:'synthetic-doctor',role:'DOCTOR'},correlationId:'synthetic-withdraw-diagnostic',deviceId:r.device_id,occurredAt:new Date().toISOString(),microphoneReady:true,acknowledgement:{sessionId:r.session_id,encounterId:r.encounter_id,commandVersion:r.command_version,state:'CONSENT_WITHDRAWN',activeRecordingMs:r.active_recording_ms}});
 console.log(JSON.stringify({classification:'SYNTHETIC_TEST_ONLY',device:result.device.state,run:result.run?.state}));
}catch(error){console.log(JSON.stringify({classification:'SYNTHETIC_TEST_ONLY',error_code:(error as any).code,error_name:(error as Error).name,controlled_error_message:(error as Error).message}));process.exitCode=1;}finally{await pool.end();}
