"""Mock collector safety/transport contracts only; not remote runtime verification."""
import unittest,json,importlib.util,pathlib
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('reader',pathlib.Path(__file__).with_name('runtime-source-reader.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
PATHS=['apps/frappe/frappe/test_'+str(i)+'.py' for i in range(17)]
class Response:
 def __init__(self,out,code=0):self.stdout=json.dumps(out).encode();self.returncode=code
class Tests(unittest.TestCase):
 def test_invalid_inputs_no_process(self):
  for paths in [None,[],PATHS[:16],PATHS[:16]+[PATHS[0]],PATHS[:16]+['apps/frappe/frappe/../private.env'],PATHS[:16]+['sites/site_config.json'],PATHS[:16]+['apps/frappe/frappe/private.env']]:
   with self.subTest(paths=paths),patch.object(m.subprocess,'run') as run:
    with self.assertRaises(ValueError):m.collect(paths)
    run.assert_not_called()
 def test_daemon_refusal_stops(self):
  with patch.object(m.subprocess,'run',return_value=Response({},1)) as run:r=m.collect(PATHS);self.assertEqual(run.call_count,1);self.assertIn('error',r)
 def test_stopped_container_not_verified(self):
  with patch.object(m.subprocess,'run',return_value=Response({'status':'exited'})) as run:r=m.collect(PATHS);self.assertEqual(run.call_count,1);self.assertIn('error',r)
 def test_invalid_daemon_json(self):
  x=Response({});x.stdout=b'invalid'
  with patch.object(m.subprocess,'run',return_value=x):self.assertEqual(m.collect(PATHS)['error'],'BACKEND_RUNNING_METADATA_NOT_VERIFIED')
 def test_fixed_metadata_fields_and_no_business_commands(self):
  before={'status':'running','image_id':'sha256:'+'a'*64};results=[Response(before),Response({'image_id':before['image_id']}),Response({'files_before':[]}),Response(before)]
  with patch.object(m.subprocess,'run',side_effect=results) as run:
   r=m.collect(PATHS);self.assertEqual(run.call_count,4);self.assertEqual(r['ERP_HTTP_requests'],0)
   commands=[x.args[0] for x in run.call_args_list];self.assertEqual([x[:3] for x in commands],[['docker','container','inspect'],['docker','image','inspect'],['docker','exec','-i'],['docker','container','inspect']]);self.assertNotIn('.Env',json.dumps(commands));self.assertNotIn('.Mounts',json.dumps(commands))
   inner=run.call_args_list[2].kwargs['input'].decode();self.assertNotIn('os.environ',inner);self.assertNotIn('import frappe',inner);self.assertNotIn('bench execute',inner);self.assertIn("'GIT_OPTIONAL_LOCKS':'0'",inner);self.assertIn("'--untracked-files=normal'",inner)
 def test_source_execution_refusal_not_zero_source(self):
  before={'status':'running','image_id':'sha256:'+'a'*64}
  with patch.object(m.subprocess,'run',side_effect=[Response(before),Response({}),Response({},1),Response(before)]):r=m.collect(PATHS);self.assertIn('source_error',r);self.assertNotIn('source',r)
 def test_bad_source_envelope_not_verified(self):
  before={'status':'running','image_id':'sha256:'+'a'*64};bad=Response({});bad.stdout=b'invalid'
  with patch.object(m.subprocess,'run',side_effect=[Response(before),Response({}),bad,Response(before)]):self.assertIn('source_error',m.collect(PATHS))
if __name__=='__main__':unittest.main()
