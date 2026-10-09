import fs from "node:fs";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import ts from "file:///C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic%20Management%20System/services/integration/node_modules/typescript/lib/typescript.js";
const root="C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System";
const base="d64da298a7d430b266d2baa716e99b7ca610639b";
const files=["services/integration/src/routes/medication-candidates.test.ts","services/integration/src/testing/aci0243-synthetic-closed-loop.test.ts"];
function extract(text){
 const source=ts.createSourceFile("test.ts",text,ts.ScriptTarget.Latest,true);
 function ast(n){const children=[];ts.forEachChild(n,c=>{children.push(ast(c));});return {kind:n.kind,...((ts.isIdentifier(n)||ts.isLiteralExpression(n))?{text:n.text}:{}),children};}
 const expectations=[],caseLabels=[];
 function visit(n){if(ts.isCallExpression(n)){const expr=n.expression.getText(source);if(expr.replace(/\s/g,"").startsWith("expect("))expectations.push(ast(n));if((expr==="it"||expr.startsWith("it.each("))&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))caseLabels.push(n.arguments[0].text);}ts.forEachChild(n,visit);}
 visit(source);return{expectations,caseLabels};
}
const result=[];
for(const p of files){const a=extract(execFileSync("git",["show",base+":"+p],{cwd:root}).toString()),b=extract(fs.readFileSync(root+"/"+p,"utf8"));if(JSON.stringify(a)!==JSON.stringify(b))throw Error("ASSERTION_OR_CASE_DRIFT "+p);result.push({path:p,expectation_call_trees:a.expectations.length,test_case_labels:a.caseLabels.length,exact_semantic_equality:true,canonical_witness_sha256:crypto.createHash("sha256").update(JSON.stringify(a)).digest("hex")});}
fs.writeFileSync("C:/Temp/aci0340-assertions-preserved.json",JSON.stringify(result,null,2)+"\n");console.log(JSON.stringify(result));
