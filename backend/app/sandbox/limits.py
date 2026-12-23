"""Every size, time and memory bound of the sandbox in one place."""

# Input
MAX_EXPRESSION_LENGTH = 4_000
MAX_PLOT_EXPRESSIONS = 12
MAX_PLOT_SAMPLES = 2_000

# Evaluation (inside a worker)
MAX_ITEMS = 100_000  # elements in one list, set or range
MAX_TOTAL_ITEMS = 1_000_000  # elements produced during one evaluation
MAX_MATRIX_ENTRIES = 2_500
MAX_INTEGER_BITS = 200_000  # about 60,000 digits
MAX_SEQUENCE_INDEX = 20_000  # n in factorial(n), fibonacci(n), ...
MAX_PRECISION_DIGITS = 1_000

# Output
MAX_TEXT_LENGTH = 8_000
MAX_LATEX_LENGTH = 16_000
MAX_ERROR_LENGTH = 300
MAX_RESPONSE_BYTES = 4_000_000

# Processes
WORKER_COUNT = 2
MAX_PENDING_JOBS = 12  # running plus queued; further calls are refused
MAX_JOBS_PER_WORKER = 200  # recycled afterwards, so SymPy's caches cannot grow for ever
MAX_TIMEOUT_S = 30.0
WORKER_STARTUP_TIMEOUT_S = 60.0
# Address space, of which an idle worker needs a part. All workers at their limit plus the API have
# to fit into the 1 GB of the production service, or the system kills whatever is largest.
WORKER_MEMORY_BYTES = 400 * 1024 * 1024
