import fs from "node:fs";
import ts from "file:///C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic%20Management%20System/services/integration/node_modules/typescript/lib/typescript.js";
const root="C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System";
for(const p of ["services/integration/src/routes/medication-candidates.test.ts","services/integration/src/testing/aci0243-synthetic-closed-loop.test.ts"]){
 const file=root+"/"+p,text=fs.readFileSync(file,"utf8"),source=ts.createSourceFile(p,text,ts.ScriptTarget.Latest,true),calls=[];
 function visit(n){if(ts.isCallExpression(n))calls.push(n);ts.forEachChild(n,visit);}visit(source);
 const edits=new Map();let constructors=0;
 for(const call of calls.filter(n=>n.expression.getText(source)==="saveReviewedInstructionTestFixture")){
  const receiver=call.arguments[0].getText(source),prior=calls.filter(n=>n.pos<call.pos&&n.expression.getText(source)===receiver+".saveStagedRelease").sort((a,b)=>b.pos-a.pos)[0];
  if(!prior)throw Error("FIXTURE_CONSTRUCTOR_MISSING");
  const input=prior.arguments[0];if(!ts.isObjectLiteralExpression(input))throw Error("FIXTURE_CONSTRUCTOR_SHAPE");
  const property=input.properties.find(n=>ts.isPropertyAssignment(n)&&n.name.getText(source)==="release");if(!property||!ts.isObjectLiteralExpression(property.initializer))throw Error("FIXTURE_RELEASE_SHAPE");
  for(const n of property.initializer.properties)if(ts.isPropertyAssignment(n)){
   const name=n.name.getText(source),value={status:'"STAGED"',reviewStatus:'"DRAFT"',reviewedBy:'null',reviewedAt:'null'}[name];
   if(value)edits.set(n.initializer.getStart(source),{end:n.initializer.end,value});
  }
  const audit=input.properties.find(n=>ts.isPropertyAssignment(n)&&n.name.getText(source)==="audit");
  if(audit&&ts.isObjectLiteralExpression(audit.initializer))for(const n of audit.initializer.properties)if(ts.isPropertyAssignment(n)&&n.name.getText(source)==="eventType")edits.set(n.initializer.getStart(source),{end:n.initializer.end,value:'"KNOWLEDGE_RELEASE_IMPORTED"'});
  constructors++;
 }
 let result=text;for(const[start,{end,value}]of [...edits].sort(([a],[b])=>b-a))result=result.slice(0,start)+value+result.slice(end);
 fs.writeFileSync(file,result);console.log(p+" staged constructors="+constructors);
}
