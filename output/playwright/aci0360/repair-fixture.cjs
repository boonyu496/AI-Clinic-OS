const {createRequire}=require('node:module');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'../../..');
const {Pool}=createRequire(path.join(root,'services/integration/package.json'))('pg');
const schema='aci0360_browser_325ef48122e54ceda4db6a90d1be8766';
(async()=>{
 const pool=new Pool({connectionString:'postgresql://chenyu@127.0.0.1:55458/postgres',options:`-c search_path=${schema}`});
 try {
  for(const name of ['0019_create_staff_identity_lifecycle.sql','0031_clinic_scribe_runtime_custody.sql','0032_platform_provider_secret_and_clinic_capability.sql','0038_platform_tenant_clinic_lifecycle.sql','0039_platform_scribe_security_remediation.sql']) await pool.query(await fs.readFile(path.join(root,'services/integration/migrations',name),'utf8'));
  console.log(JSON.stringify({classification:'SYNTHETIC_TEST_ONLY',result:'FIXTURE_PREREQUISITES_INSTALLED',schema}));
 } finally {await pool.end();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
