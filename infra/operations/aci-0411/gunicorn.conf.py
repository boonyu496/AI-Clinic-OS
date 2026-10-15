"""Review and compose with the current configuration before any installation."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gunicorn_observer import post_worker_init, post_request
