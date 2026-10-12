import importlib.util,copy,json
from pathlib import Path
source=Path(__file__).parent/'reconcile_inventory.py'
spec=importlib.util.spec_from_file_location('inventory',source);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
baseline={'files':{'old.ts':'a'},'required_items':['ACI-0001'],'records':[{'work_item_id':'ACI-0001'}]}
record={'work_item_id':'ACI-0002','new_record':True,'acceptance_granted':True,'independent':True,'authorized_pin_paths':{'old.ts':'b','new.ts':'c'}}
args=[baseline,{'old.ts':'b','new.ts':'c'},{'guard':'x'},{'guard':'x'},[{'work_item_id':'ACI-0001'},record],['ACI-0001','ACI-0002']]
assert len(m.check_coverage(*args))==2
results=['exact accepted witness permits diagnostic coverage']
def reject(label,code,change):
    modified=copy.deepcopy(args);extra=change(modified) or {}
    try:m.check_coverage(*modified,**extra)
    except ValueError as e:
        assert str(e).startswith(code),(label,str(e));results.append(label);return
    raise AssertionError('REJECTION_MISSING:'+label)
reject('cannot activate from inventory','UNAUTHORIZED_ACTIVATION',lambda x:{'activation':True})
reject('baseline paths cannot disappear','BASELINE_PATH_OMISSION',lambda x:x[1].pop('old.ts') and None)
reject('control bytes cannot change','CONTROL_BYTES_CHANGED',lambda x:x[3].update(guard='y'))
reject('mandatory item cannot disappear','REQUIRED_ITEM_OMISSION',lambda x:x[5].clear())
reject('accepted record cannot disappear','ACCEPTED_RECORD_OMISSION',lambda x:x[4].pop(0) and None)
reject('duplicate records denied','ACCEPTED_RECORD_OMISSION',lambda x:x[4].append(copy.deepcopy(x[4][1])))
reject('unaccepted pin rejected','UNACCEPTED_OR_SELF_REVIEWED_RECORD',lambda x:x[4][1].update(acceptance_granted=False))
reject('self review rejected','UNACCEPTED_OR_SELF_REVIEWED_RECORD',lambda x:x[4][1].update(independent=False))
reject('current unaccepted bytes rejected','UNACCEPTED_SOURCE_BYTE',lambda x:x[1].update({'new.ts':'unknown'}))
print(json.dumps({'tests':len(results),'pass':len(results),'skip':0,'cases':results,'boundary':'Offline coverage function; no clinical/DB/browser/production claim'}))
