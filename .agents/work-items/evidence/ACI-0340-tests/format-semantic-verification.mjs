import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import prettier from 'file:///C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/node_modules/prettier/index.mjs';
import ts from 'file:///C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System/services/integration/node_modules/typescript/lib/typescript.js';
const root='C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System';
const base='d64da298a7d430b266d2baa716e99b7ca610639b';
const paths=JSON.parse(fs.readFileSync(path.join(root,'.agents/work-items/evidence/ACI-0339-tests/full-format-final.json'))).warning_paths;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const cli=path.join(root,'node_modules/prettier/bin/prettier.cjs');
if(prettier.version!=='3.9.6'||paths.length!==20)throw Error('TOOL_OR_SCOPE_MISMATCH');
function check(args){const p=spawnSync(process.execPath,[cli,'--check',...args],{cwd:root,encoding:'utf8'});const o=p.stdout+p.stderr;return{exit_code:p.status,warning_paths:o.split(/\r?\n/).filter(s=>s.startsWith('[warn] ')&&!s.includes('Code style issues')).map(s=>s.slice(7)),output:o};}
const baseline=JSON.parse(fs.readFileSync('C:/Temp/aci0340-full-format-before.json','utf8'));
const results=[];
for(const p of paths){
 const file=path.join(root,p),current=fs.readFileSync(file),before=execFileSync('git',['show',base+':'+p],{cwd:root});
 const options=await prettier.resolveConfig(file);const after=await prettier.format(before.toString('utf8'),{...options,filepath:file});
 if(!current.equals(before)&&current.toString('utf8')!==after)throw Error('UNEXPECTED_TARGET_WORK '+p);
 let semantic;
 if(p.endsWith('.json'))semantic=JSON.stringify(JSON.parse(before))===JSON.stringify(JSON.parse(after));
 else if((p.endsWith('.ts')||p.endsWith('.tsx'))){
  function tokens(s){const scan=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,s);let a=[];for(let t=scan.scan();t!==ts.SyntaxKind.EndOfFileToken;t=scan.scan())if(t!==ts.SyntaxKind.WhitespaceTrivia&&t!==ts.SyntaxKind.NewLineTrivia)a.push([t,scan.getTokenText()]);return a;}
  function syntax(s){const input=p.endsWith('.tsx')?ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText:s;const file=ts.createSourceFile(p.endsWith('.tsx')?'compiled.js':p,input,ts.ScriptTarget.Latest,true);function ast(n){const children=[];ts.forEachChild(n,c=>{children.push(ast(c));});return {kind:n.kind,...((ts.isIdentifier(n)||ts.isLiteralExpression(n))?{text:n.text}:{}),children};}return ast(file);}
  const comments=s=>tokens(s).filter(([k])=>k===ts.SyntaxKind.SingleLineCommentTrivia||k===ts.SyntaxKind.MultiLineCommentTrivia);
  semantic=JSON.stringify(syntax(before.toString('utf8')))===JSON.stringify(syntax(after))&&JSON.stringify(comments(before.toString('utf8')))===JSON.stringify(comments(after));
 }else {
  function normalized(n){if(Array.isArray(n))return n.map(normalized);if(n&&typeof n==='object')return Object.fromEntries(Object.entries(n).filter(([k])=>k!=='position').map(([k,v])=>[k,k==='value'&&n.type==='text'?v.replace(/\s+/g,' '):k==='value'&&n.type==='code'&&n.lang==='json'?JSON.parse(v):normalized(v)]));return n;}
  const original=await prettier.__debug.parse(before.toString('utf8'),{...options,filepath:file});const formatted=await prettier.__debug.parse(after,{...options,filepath:file});
  semantic=JSON.stringify(normalized(original.ast))===JSON.stringify(normalized(formatted.ast));
  if(!semantic){fs.writeFileSync('C:/Temp/aci0340-md-before-ast.json',JSON.stringify(normalized(original.ast),null,2));fs.writeFileSync('C:/Temp/aci0340-md-after-ast.json',JSON.stringify(normalized(formatted.ast),null,2));}
 }
 if(!semantic)throw Error('SEMANTIC_OR_NONWHITESPACE_DIFF '+p);
 if(await prettier.format(after,{...options,filepath:file})!==after)throw Error('NOT_IDEMPOTENT '+p);
 if(process.argv.includes('--verify-only')){if(current.toString('utf8')!==after)throw Error('VERIFY_ONLY_NOT_FORMATTED '+p);}else fs.writeFileSync(file,after,'utf8');results.push({path:p,before_sha256:hash(before),after_sha256:hash(after),semantic_equal:true,validation:p.endsWith('.json')?'JSON parse deep equality':(p.endsWith('.ts')||p.endsWith('.tsx'))?'TypeScript semantic syntax-tree and comment text equality':'Markdown AST equal except source positions and paragraph whitespace',idempotent:true});
}
const target=check(paths),after=check(['.']);
if(target.exit_code!==0||target.warning_paths.length)throw Error('TARGET_FORMAT_NOT_FIXED');
const old=new Set(baseline.warning_paths),now=new Set(after.warning_paths),fixed=[...old].filter(p=>!now.has(p)),introduced=[...now].filter(p=>!old.has(p));
if(fixed.length!==20||paths.some(p=>!fixed.includes(p))||introduced.length)throw Error('NON_TARGET_FORMAT_DRIFT');
const report={work_item_id:'ACI-0340',parent:base,prettier_version:prettier.version,node_version:process.version,formatter_cli_sha256:hash(fs.readFileSync(cli)),files:results,target_check:target,full_before:baseline,full_after:after,fixed_paths:fixed,non_target_warning_set_preserved:true,introduced_warnings:[],remote_modified:false,build_executed:false};
fs.writeFileSync('C:/Temp/aci0340-format-result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({target_paths:20,target_exit:target.exit_code,full_before:baseline.exit_code,full_before_warning_count:baseline.warning_paths.length,full_after:after.exit_code,full_after_warning_count:after.warning_paths.length,non_target_warning_set_preserved:true,semantics:'PASS',idempotence:'PASS'}));


