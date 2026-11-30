"""Start the family practice server after Windows sign-in and Wi-Fi connection."""
import os
import runpy
import sys
import time
from pathlib import Path

if __name__ == "__main__":
    with open(os.devnull, "w", encoding="utf-8") as sink:
        sys.stdout = sys.stderr = sink
        while True:
            try:
                runpy.run_path(str(Path(__file__).with_name("lan.py")), run_name="__main__")
                break
            except OSError as error:
                if error.winerror == 10048:  # An instance already owns the port.
                    break
                if error.winerror not in {10049, 10050, 10051, 10065}:
                    raise
                time.sleep(10)
