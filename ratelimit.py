"""In-process sliding-window rate limiter for the JSON API.

A small, dependency-free token bucket keyed by client IP. Designed for the
single-process Flask deployment this app targets. If the app is ever scaled to
multiple workers, this limiter must move behind a shared store (e.g. Redis)
because each process keeps its own window.
"""
import time
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, limit=30, window=60):
        self.limit = limit
        self.window = window
        self._hits = defaultdict(deque)

    def allow(self, key):
        """Record a hit and return True if the key is within its limit."""
        now = time.monotonic()
        queue = self._hits[key]
        while queue and now - queue[0] > self.window:
            queue.popleft()
        if len(queue) >= self.limit:
            return False
        queue.append(now)
        return True

    def reset(self, key=None):
        """Clear the window for one key (or everything when key is None)."""
        if key is None:
            self._hits.clear()
        else:
            self._hits.pop(key, None)
