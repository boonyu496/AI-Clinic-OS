import {writeFileSync} from 'node:fs';
import {evaluateClinCoreRequest} from './infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs';
const observations=[];
for(const id of ['forged-receipt-a','arbitrary-receipt-b']){
 const observed=evaluateClinCoreRequest({session:{role:'DOCTOR',scope:{tenantId:'tenant-a',clinicId:'clinic-a'},accountStatus:'ACTIVE'},targetScope:{tenantId:'tenant-a',clinicId:'clinic-a'},requestedAction:'ENCOUNTER_CREATE',headers:{'idempotency-key':'independent-key'},encounterInput:{patientId:'synthetic-p1',confirmationId:id},confirmationReceipt:{id,patientId:'synthetic-p1',expiresAt:'2000-01-01T00:00:00Z',actorId:'other-user',scope:{tenantId:'tenant-b',clinicId:'clinic-b'}}});
 observations.push({id,observed});
}
writeFileSync('evaluator-observations.json',JSON.stringify(observations,null,2)+'\n');console.log(JSON.stringify(observations));
if(!observations.every(x=>x.observed.allowed))process.exit(1);
