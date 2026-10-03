import Fastify from 'fastify';
import { DefaultAuthorizationService } from '../../src/domain/default-authorization-service.ts';
import { InMemoryStopWriteRepository } from '../../src/adapters/stop-write/in-memory-stop-write-repository.ts';
import { registerStopWriteRoutes } from '../../src/routes/stop-write.ts';
import { AppError } from '../../src/errors.ts';
const scope = {tenantId:'ten_default', clinicId:'cli_default'};
const principal = {id:'doc-probe', displayName:'Doctor', roleAssignments:[{...scope,role:'DOCTOR',active:true}], clinicMemberships:[{...scope,active:true}], clinicalQualifications:[{...scope,type:'PHYSICIAN',active:true}]};
const repo = new InMemoryStopWriteRepository();
const app = Fastify();
app.setErrorHandler((error,request,reply)=>reply.status(error instanceof AppError ? error.statusCode : 500).send({code:error instanceof AppError ? error.code : 'UNKNOWN'}));
registerStopWriteRoutes(app,{stopWriteLatchRepository:repo,stopWriteAuditRepository:{append:async (entry:any)=>{if(entry.action==='STOP_WRITE_RELEASED') throw new Error('audit down');}},principalResolver:{resolve:async()=>principal},authorizationService:new DefaultAuthorizationService()});
const h={'x-tenant-id':scope.tenantId,'x-clinic-id':scope.clinicId};
const call=async(url:string,payload:any)=>{const r=await app.inject({method:'POST',url,headers:h,payload}); return {http:r.statusCode,code:r.json().code,mode:r.json().state?.mode};};
async function main(){
console.log('latch',await call('/v1/ops/stop-write/latch',{reason:'review probe'}));
console.log('to_read_only',await call('/v1/ops/stop-write/transition-to-read-only',{note:'review'}));
console.log('signoff_zero_records',await call('/v1/ops/paper-reconciliation/sign-off',{signOffNote:'review signoff'}));
console.log('release_audit_failure',await call('/v1/ops/stop-write/release',{releaseNote:'review release'}));
const status=await app.inject({method:'GET',url:'/v1/ops/stop-write/status',headers:h});
console.log('state_after_503',status.json().state.mode);
console.log('state_new_repository', (await new InMemoryStopWriteRepository().getState(scope)).mode);
const repo2=new InMemoryStopWriteRepository(); const actor={id:'doc-probe',role:'DOCTOR',name:'Doctor'} as const; await repo2.latch(scope,actor,'review'); await repo2.transitionToReadOnly(scope,actor); await repo2.signOffReconciliation(scope,{id:'doc-probe',name:'Doctor'},'review signoff'); await repo2.recordPaperReconciliation({...scope,paperDocType:'PAPER-RX',paperSerialNo:'PRX-X',electronicReferenceId:'nonexistent',patientIdentifier:'SYN-X',status:'DISCREPANCY_FLAGGED',reconciledBy:actor,reconciledAt:new Date().toISOString()}); console.log('post_signoff_discrepancy_count',(await repo2.getReconciliationSummary(scope)).discrepancyCount); console.log('release_after_unresolved_discrepancy',(await repo2.release(scope,actor,'review release')).mode);
await app.close();
}
main().catch(e=>{console.error(e);process.exitCode=1;});


