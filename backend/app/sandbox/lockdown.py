"""Second line of defence: what a worker process may do even if the interpreter is bypassed.

The interpreter is meant to make all of this unreachable. If a SymPy bug ever turns an expression
into Python code, an audit hook (PEP 578, impossible to remove once installed) still refuses to run
code built from strings, start processes, open sockets, or touch files. This is a safety net and
not a full OS sandbox, so workers also start without secrets in their environment, and the API
process hides its own from them.
"""

import os
import sys
import sysconfig
from importlib import import_module
from pathlib import Path
from types import CodeType

FORBIDDEN_EVENTS = (
    "_posixsubprocess.",
    "_winapi.",
    "ctypes.",
    "ftplib.",
    "gc.",
    "mmap.",
    "os.",
    "pty.",
    "shutil.",
    "socket.",
    "subprocess.",
    "sys.monitoring.",
    "sys.setprofile",
    "sys.settrace",
    "urllib.",
    "winreg.",
)
# SymPy imports modules lazily, and importing lists directories and reads Python files.
IMPORT_EVENTS = frozenset({"os.listdir", "os.scandir"})
PYTHON_FILES = (".py", ".pyc")
# Library modules that generate code from numbers and field names, never from an expression's text.
# The one that must stay out is sympy_parser, which evaluates strings.
CODE_GENERATORS = (
    "sympy.polys.monomials",
    "sympy.utilities.lambdify",
    "collections",
    "dataclasses",
)

PR_SET_DUMPABLE = 4  # From <linux/prctl.h>.


def install_audit_hook() -> None:
    """Forbid side effects in this process from now on."""
    app_folder = Path(__file__).parents[1]
    library_folders = map(sysconfig.get_path, ("stdlib", "platstdlib", "purelib", "platlib"))
    code_folders = tuple({f"{Path(folder)}{os.sep}" for folder in (app_folder, *library_folders)})
    generator_files = frozenset(import_module(name).__file__ for name in CODE_GENERATORS)

    # Everything the hook uses is a default argument. Code running in this process could rebind
    # module variables and even builtins, but it cannot get hold of the hook to change these.
    def refuse_side_effects(
        event: str,
        args: tuple[object, ...],
        code_folders: tuple[str, ...] = code_folders,
        generator_files: frozenset[str | None] = generator_files,
        python_files: tuple[str, ...] = PYTHON_FILES,
        forbidden_events: tuple[str, ...] = FORBIDDEN_EVENTS,
        import_events: frozenset[str] = IMPORT_EVENTS,
        get_frame=sys._getframe,
        type_of=type,
        text_type=str,
        code_type=CodeType,
        error=PermissionError,
    ) -> None:
        if event == "open":
            path = args[0] if args[1] in ("r", "rb") else None
        elif event == "exec":
            # Frame 0 is this hook and frame 1 is whoever called exec, eval or import.
            if get_frame(1).f_code.co_filename in generator_files:
                return
            path = args[0].co_filename if type_of(args[0]) is code_type else None
        elif event.startswith(forbidden_events) and event not in import_events:
            raise error("This operation is not allowed.")
        else:
            return

        # The exact type, because a subclass of str could answer these questions as it likes.
        is_python_file = (
            type_of(path) is text_type
            and path.startswith(code_folders)
            and path.endswith(python_files)
            and ".." not in path
        )
        if not is_python_file:
            raise error("Only Python files of this application are allowed.")

    sys.addaudithook(refuse_side_effects)


def limit_resources(memory_bytes: int) -> None:
    """Cap memory and forbid writing files. Windows has no equivalent, so it is skipped there."""
    if sys.platform != "linux":
        return
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def hide_process_from_workers() -> None:
    """Keep other processes of the same user out of this one's memory and environment.

    For the API process, whose environment holds every key. Linux would otherwise show it to the
    workers under /proc. They are not affected themselves: starting a program undoes the setting.
    """
    if sys.platform != "linux":
        return
    # Not at the top of the file: loaded in a worker, it would offer ways around the audit hook.
    import ctypes

    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "The process could not be hidden from its workers.")
