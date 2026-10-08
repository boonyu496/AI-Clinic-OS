import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const cli=process.env.ACI0325_PLAYWRIGHT_CLI || 'C:/Users/陈雨/AppData/Local/npm-cache/_npx/31e32ef8478fbf80/node_modules/@playwright/cli/playwright-cli.js';
const outputs=[];
const call=(...args)=>{const out=execFileSync(process.execPath,[cli,'-s=aci0325-evidence',...args],{cwd:'C:/Temp',encoding:'utf8',timeout:60000,maxBuffer:4000000});outputs.push(out);if(out.includes('### Error'))throw Error(out);return out;};
const snapshot=()=>call('snapshot');
const ref=(text,regex)=>{const found=text.match(regex);if(!found)throw Error('Snapshot control missing: '+regex);return found[1]};
try {
call('open','http://127.0.0.1:5181/');call('resize','390','844');
call('eval',`async()=>{await fetch('/fixture/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'unknown-first'})});}`);
let snap=snapshot();call('select',ref(snap,/combobox "选择常用诊断".*\[ref=([^\]]+)\]/),'J06.9');
snap=snapshot();call('click',ref(snap,/button \[ref=([^\]]+)\]/));call('dialog-accept');
snap=snapshot();const recovery=ref(snap,/button "重新核对原确认" \[ref=([^\]]+)\]/);
call('eval',`()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('重新核对原确认'));const p=Array.from(document.querySelectorAll('p')).find(p=>p.textContent.includes('原诊断确认结果待核实'));if(!b||b.closest('details')||!b.getBoundingClientRect().height||!p||p.closest('details')||document.querySelector('details').open||!document.querySelector('select').disabled)throw Error('Recovery visibility/blocking regression');return {result:'PASS',recoveryVisible:true,manualDetailsClosed:true,newSignatureBlocked:true};}`);
call('screenshot','--filename=C:/Temp/aci0325-visible-blocked.png');
call('click',recovery);call('dialog-accept');snapshot();
call('eval',`async()=>{const s=await(await fetch('/fixture/state')).json();if(s.writes!==1||s.posts.length!==2||s.posts[0].key!==s.posts[1].key||JSON.stringify(s.posts[0].body)!==JSON.stringify(s.posts[1].body)||document.querySelector('[data-testid=readbacks]').textContent!=='结果回读：1')throw Error('Original operation not recovered');return {result:'PASS',writes:1,requests:2,sameKey:true,samePayload:true,readbacks:1};}`);
call('screenshot','--filename=C:/Temp/aci0325-visible-recovered.png');
call('eval',`async()=>{await fetch('/fixture/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'delayed-success'})});}`);call('reload');
snap=snapshot();call('select',ref(snap,/combobox "选择常用诊断".*\[ref=([^\]]+)\]/),'J06.9');snap=snapshot();call('click',ref(snap,/button \[ref=([^\]]+)\]/));call('dialog-accept');
snap=snapshot();call('click',ref(snap,/button "切换到就诊B".*\[ref=([^\]]+)\]/));
call('run-code','async(page)=>{await page.waitForTimeout(16000);}');snapshot();
call('eval',`()=>{if(document.querySelector('[data-testid=visit]').textContent!=='当前合成就诊：enc-b'||document.querySelector('[data-testid=readbacks]').textContent!=='结果回读：0'||document.querySelector('select').disabled||document.querySelector('[role=alert]'))throw Error('Late response contaminated new encounter');return {result:'PASS',delayMs:15000,waitAfterSwitchMs:16000,newEncounterReadbacks:0,selectionEnabled:true};}`);
call('screenshot','--filename=C:/Temp/aci0325-resume-late-isolated.png');call('console');
outputs.push('CONTROLLED_BROWSER=PASS; real React component + typed client; mock HTTP/synthetic encounter; NOT real FHIR/E2E.');
console.log(outputs.at(-1));
} finally {fs.writeFileSync('C:/Temp/aci0325-resume-browser.txt',outputs.join('\n'));}
