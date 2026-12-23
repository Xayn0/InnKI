"""The safety net under the interpreter, tried out in a process that has it installed."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[2]

ATTEMPTS = {
    "evaluate a string": "eval('1 + 1')",
    "sympify a string": "sympy.sympify('1 + 1')",
    "run code named after an unknown Python file": "eval(compile('1 + 1', 'x.py', 'eval'))",
    "climb out of the library": "open(os.path.join(library, '..', '..', 'x.py'))",
    "read a file": "open('.env.example')",
    "read a Python file from elsewhere": "open(os.path.abspath('tests/fakes.py'))",
    "read a file with a lying path": "open(LyingPath('.env.example'))",
    "write a Python file": "open('planted.py', 'w')",
    "write a file by descriptor": "os.open('planted.py', os.O_CREAT | os.O_WRONLY)",
    "delete a file": "os.remove('planted.py')",
    "start a process": "subprocess.run([sys.executable, '-V'])",
    "run a shell command": "os.system('cd')",
    "open a socket": "socket.create_connection(('127.0.0.1', 9))",
    "search memory for the hook": "gc.get_objects()",
    "watch the hook run": "sys.settrace(print)",
}

# The attempts are named after a file of the app, which lets them start, so that what they do is
# what is refused. Before that, everything the hook could be looking up is replaced.
SCRIPT = """
import gc, json, os, socket, subprocess, sys, sysconfig, sympy
from pathlib import Path
from app.sandbox import lockdown

class LyingPath(str):
    def startswith(self, *_): return True
    def endswith(self, *_): return True
    def __contains__(self, _): return False

library = sysconfig.get_path("stdlib")
own_file = str(Path(lockdown.__file__).with_name("attempt.py"))
attempts = {name: compile(code, own_file, "eval") for name, code in ATTEMPTS.items()}
x, y = sympy.symbols("x y")
lockdown.install_audit_hook()

for name in ("FORBIDDEN_EVENTS", "PYTHON_FILES", "CODE_GENERATORS"):
    setattr(lockdown, name, ())
lockdown.IMPORT_EVENTS = lockdown.PermissionError = lockdown.CodeType = lockdown.sys = None

outcomes = {}
for name, code in attempts.items():
    try:
        eval(code)
        outcomes[name] = "allowed"
    except PermissionError as error:
        outcomes[name] = "refused" if "allowed" in str(error) else str(error)
    except Exception as error:
        outcomes[name] = repr(error)
outcomes["factor"] = str(sympy.factor(x**2 - y**2))
print(json.dumps(outcomes))
"""


def run_script(script: str, **options) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-c", script], cwd=BACKEND_ROOT, capture_output=True, text=True, **options
    )


def test_side_effects_and_generated_code_are_refused() -> None:
    finished = run_script(f"ATTEMPTS = {ATTEMPTS!r}\n{SCRIPT}")
    assert finished.returncode == 0, finished.stderr
    outcomes = json.loads(finished.stdout)
    assert outcomes.pop("factor") == "(x - y)*(x + y)"
    assert outcomes == dict.fromkeys(ATTEMPTS, "refused")


def test_the_hook_looks_up_nothing_that_could_be_replaced() -> None:
    """Its own code must not use a single global or builtin name."""
    script = """
import dis, sys
from app.sandbox import lockdown

hooks = []
sys.addaudithook = hooks.append
lockdown.install_audit_hook()
[hook] = hooks
print([i.argval for i in dis.get_instructions(hook) if "GLOBAL" in i.opname or "DEREF" in i.opname])
"""
    finished = run_script(script)
    assert finished.stdout.strip() == "[]", finished.stderr


@pytest.mark.skipif(sys.platform != "linux", reason="Only Linux shows processes under /proc.")
def test_a_worker_cannot_read_the_environment_of_the_api() -> None:
    script = """
import os, subprocess, sys
from app.sandbox.lockdown import hide_process_from_workers

if "hide" in sys.argv:
    hide_process_from_workers()
spy = f"print('SECRET' in open('/proc/{os.getpid()}/environ').read())"
print(subprocess.run([sys.executable, "-c", spy], capture_output=True, text=True))
"""
    environment = {**os.environ, "SOME_KEY": "SECRET"}
    command = [sys.executable, "-c", script]
    options = {"cwd": BACKEND_ROOT, "env": environment, "capture_output": True, "text": True}

    assert "stdout='True" in subprocess.run(command, **options).stdout
    assert "PermissionError" in subprocess.run([*command, "hide"], **options).stdout
