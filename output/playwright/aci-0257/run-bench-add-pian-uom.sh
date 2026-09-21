#!/bin/bash
set -euo pipefail
sed -i 's/\r$//' /tmp/aci0257-bench-add-pian-uom.py
docker cp /tmp/aci0257-bench-add-pian-uom.py clinic-os-production-operations-erpnext-backend-1:/tmp/aci0257-bench-add-pian-uom.py
docker exec clinic-os-production-operations-erpnext-backend-1 bench --site erp.internal execute "exec(open('/tmp/aci0257-bench-add-pian-uom.py').read(), globals())"
