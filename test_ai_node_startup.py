import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


DEPLOY = Path(__file__).resolve().parent / "deploy"


class StartupTests(unittest.TestCase):
    def test_silent_supervisor_restarts_on_error_and_exits_on_duplicate(self):
        with tempfile.TemporaryDirectory(prefix="node test ") as folder:
            launcher = Path(folder) / "launch-ai-node.pyw"
            launcher.write_bytes((DEPLOY / launcher.name).read_bytes())
            args = ["-ServerAlias", "test.invalid", "-RemotePort", "11435", "-WithOwner"]
            with patch.object(sys, "argv", [str(launcher), *args]), \
                    patch.dict(os.environ, SystemRoot=folder), \
                    patch.object(subprocess, "CREATE_NO_WINDOW", 0x08000000, create=True), \
                    patch("time.sleep") as sleep, patch("subprocess.run") as run:
                run.side_effect = [subprocess.CompletedProcess([], n) for n in (1, 0)]
                runpy.run_path(str(launcher), run_name="__main__")
            self.assertEqual(run.call_count, 2)
            sleep.assert_called_once_with(15)
            for call in run.call_args_list:
                command = call.args[0]
                self.assertIn("-NonInteractive", command)
                self.assertEqual(command[command.index("-WindowStyle")+1], "Hidden")
                self.assertEqual(command[command.index("-File")+1:],
                                 [str(Path(folder).resolve() / "start-ai-node.ps1"), *args])
                self.assertEqual(call.kwargs["creationflags"], 0x08000000)
                self.assertEqual(call.kwargs["stdin"], subprocess.DEVNULL)

    @unittest.skipUnless(sys.platform == "win32", "Windows PowerShell")
    def test_existing_node_lock_is_a_clean_exit(self):
        with tempfile.TemporaryDirectory(prefix="node lock ") as folder:
            check = """
            $ErrorActionPreference = 'Stop'
            $lock = [IO.File]::Open((Join-Path $env:TEST_NODE 'node.lock'),'OpenOrCreate','ReadWrite','None')
            try {
                & $env:TEST_SCRIPT -HomeDir $env:TEST_NODE -ServerAlias test.invalid
                exit $LASTEXITCODE
            } finally { $lock.Dispose() }
            """
            result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", check],
                                    env={**os.environ, "TEST_NODE":folder,
                                         "TEST_SCRIPT":str(DEPLOY / "start-ai-node.ps1")},
                                    creationflags=subprocess.CREATE_NO_WINDOW, capture_output=True, timeout=12)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ["node.lock"])
