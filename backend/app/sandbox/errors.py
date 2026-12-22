"""Exceptions of the compute sandbox. Kept free of SymPy so the API process can import them."""


class SandboxError(Exception):
    """A computation failed. The message is short and safe to show to the model."""


class ExpressionError(SandboxError):
    """The expression is wrong or too expensive. The message says how to fix it."""
