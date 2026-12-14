"""Run the PowerShell supervisor without allocating a Windows login console."""
import os
import subprocess
import sys
import time
from pathlib import Path


def main():
    folder = Path(__file__).resolve().parent
    shell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    command = [str(shell), "-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
               "-File", str(folder / "start-ai-node.ps1"), *sys.argv[1:]]
    # A second shortcut exits normally on the lock. Retry only a failed supervisor.
    while True:
        with (folder / "node.err").open("wb") as errors:
            result = subprocess.run(command, cwd=folder, creationflags=subprocess.CREATE_NO_WINDOW,
                                    stdin=subprocess.DEVNULL, stdout=errors, stderr=subprocess.STDOUT)
        if result.returncode == 0:
            return
        time.sleep(15)


if __name__ == "__main__":
    main()
