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
IMPORT_EVENTS = frozenset({"os.listdir", "os.scandir"})
PYTHON_FILES = (".py", ".pyc")
CODE_GENERATORS = (
    "sympy.polys.monomials",
    "sympy.utilities.lambdify",
    "collections",
    "dataclasses",
)

PR_SET_DUMPABLE = 4


def install_audit_hook() -> None:
    app_folder = Path(__file__).parents[1]
    library_folders = map(sysconfig.get_path, ("stdlib", "platstdlib", "purelib", "platlib"))
    code_folders = tuple({f"{Path(folder)}{os.sep}" for folder in (app_folder, *library_folders)})
    generator_files = frozenset(import_module(name).__file__ for name in CODE_GENERATORS)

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
            if get_frame(1).f_code.co_filename in generator_files:
                return
            path = args[0].co_filename if type_of(args[0]) is code_type else None
        elif event.startswith(forbidden_events) and event not in import_events:
            raise error("This operation is not allowed.")
        else:
            return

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
    if sys.platform != "linux":
        return
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def hide_process_from_workers() -> None:
    if sys.platform != "linux":
        return
    import ctypes

    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "The process could not be hidden from its workers.")
