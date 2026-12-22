"""The safety net under the interpreter, tried out in a process that has it installed."""

import json
import subprocess
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[2]

ATTEMPTS = {
    "evaluate a string": "eval('1 + 1')",
    "sympify a string": "sympy.sympify('1 + 1')",
    "read a file": "open('.env.example')",
    "write a Python file": "open('planted.py', 'w')",
    "write a file by descriptor": "os.open('planted.py', os.O_CREAT | os.O_WRONLY)",
    "delete a file": "os.remove('planted.py')",
    "start a process": "subprocess.run([sys.executable, '-V'])",
    "run a shell command": "os.system('cd')",
    "open a socket": "socket.create_connection(('127.0.0.1', 9))",
}

# Naming the attempts after a Python file lets them start, so that what they do is what is refused.
SCRIPT = """
import json, os, socket, subprocess, sys, sympy
from app.sandbox.lockdown import install_audit_hook

attempts = {name: compile(code, "attempt.py", "eval") for name, code in ATTEMPTS.items()}
x, y = sympy.symbols("x y")
install_audit_hook()

outcomes = {}
for name, code in attempts.items():
    try:
        eval(code)
        outcomes[name] = "allowed"
    except PermissionError as error:
        outcomes[name] = "refused" if "not allowed" in str(error) else str(error)
    except Exception as error:
        outcomes[name] = repr(error)
outcomes["factor"] = str(sympy.factor(x**2 - y**2))
print(json.dumps(outcomes))
"""


def test_side_effects_and_generated_code_are_refused() -> None:
    finished = subprocess.run(
        [sys.executable, "-c", f"ATTEMPTS = {ATTEMPTS!r}\n{SCRIPT}"],
        cwd=BACKEND_ROOT,
        capture_output=True,
        text=True,
    )
    assert finished.returncode == 0, finished.stderr
    outcomes = json.loads(finished.stdout)
    assert outcomes.pop("factor") == "(x - y)*(x + y)"
    assert outcomes == dict.fromkeys(ATTEMPTS, "refused")
