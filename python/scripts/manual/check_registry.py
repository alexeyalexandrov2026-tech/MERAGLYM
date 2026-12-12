import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from meraglym.osint.registry import registry

print(f"Total registered adapters: {len(registry._adapters)}")
for k, v in registry._adapters.items():
    print(f" - {k}: {v.__name__}")
