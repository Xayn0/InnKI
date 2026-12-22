"""Second line of defence: what a worker process may do even if the interpreter is bypassed.

The interpreter is meant to make all of this unreachable. If a SymPy bug ever turns an expression
into Python code, an audit hook (PEP 578, impossible to remove once installed) still refuses to run
code built from strings, start processes, open sockets, or touch files. This is a safety net and
not a full OS sandbox, so workers also start without secrets in their environment.
"""

import sys
from pathlib import Path
from types import CodeType

FORBIDDEN_EVENTS = (
    "_posixsubprocess.",
    "_winapi.",
    "ctypes.",
    "ftplib.",
    "mmap.",
    "os.",
    "pty.",
    "shutil.",
    "socket.",
    "subprocess.",
    "urllib.",
    "winreg.",
)
# SymPy imports modules lazily, and importing lists directories and reads Python files.
IMPORT_EVENTS = {"os.listdir", "os.scandir"}
PYTHON_FILES = (".py", ".pyc")
# Library modules that generate code from numbers and field names, never from an expression's text.
# The one that must stay out is sympy_parser, which evaluates strings.
CODE_GENERATORS = tuple(
    str(Path(path))
    for path in (
        "sympy/polys/monomials.py",
        "sympy/utilities/lambdify.py",
        "collections/__init__.py",
        "dataclasses.py",
    )
)


def install_audit_hook() -> None:
    sys.addaudithook(_refuse_side_effects)


def _refuse_side_effects(event: str, args: tuple[object, ...]) -> None:
    if event == "open":
        path = args[0]
        is_python_file = isinstance(path, str) and path.endswith(PYTHON_FILES)
        is_read_only = args[1] in ("r", "rb")
        if not (is_python_file and is_read_only):
            raise PermissionError("File access is not allowed.")
    elif event == "exec":
        code = args[0]
        is_from_file = isinstance(code, CodeType) and code.co_filename.endswith(PYTHON_FILES)
        # Frame 0 is this hook and frame 1 is whoever called exec, eval or import.
        if not is_from_file and not sys._getframe(1).f_code.co_filename.endswith(CODE_GENERATORS):
            raise PermissionError("Running generated code is not allowed.")
    elif event.startswith(FORBIDDEN_EVENTS) and event not in IMPORT_EVENTS:
        raise PermissionError("This operation is not allowed.")


def limit_resources(memory_bytes: int) -> None:
    """Cap memory and forbid writing files. Windows has no equivalent, so it is skipped there."""
    if sys.platform != "linux":
        return
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
