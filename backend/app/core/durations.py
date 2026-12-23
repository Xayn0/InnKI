"""Waiting times in words, for messages to users."""

import math


def describe_seconds(seconds: float) -> str:
    seconds = max(1, math.ceil(seconds))
    if seconds < 90:
        return "1 second" if seconds == 1 else f"{seconds} seconds"
    return f"{math.ceil(seconds / 60)} minutes"
