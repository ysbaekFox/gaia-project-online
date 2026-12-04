"""Exercise the actual hidden password prompt in a pseudo terminal (macOS/Linux)."""
import json
import os
import pty
import select
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PASSWORD = b'Test-Password-1234'


class AccountCliTest(unittest.TestCase):
    def check_prompt(self, first, second, success=True, room_override=False, username='probe'):
        with tempfile.TemporaryDirectory(prefix='gaia-cli-test-') as directory:
            file = Path(directory) / 'accounts.json'
            env = dict(os.environ)
            env.pop('ACCOUNT_STORE', None)
            env.pop('ROOM_STORE', None)
            env['ROOM_STORE' if room_override else 'ACCOUNT_STORE'] = str(Path(directory) / 'rooms.json' if room_override else file)
            master, slave = pty.openpty()
            process = subprocess.Popen(
                ['node', '--experimental-strip-types', 'scripts/accounts-admin.ts', '--username', username],
                cwd=ROOT, env=env, stdin=slave, stdout=slave, stderr=slave)
            os.close(slave)
            output = b''
            stage = 0
            deadline = time.monotonic() + 10
            try:
                while time.monotonic() < deadline:
                    if select.select([master], [], [], .1)[0]:
                        try:
                            output += os.read(master, 65536)
                        except OSError:
                            break
                    if stage == 0 and '화면에 표시하지 않음): '.encode() in output:
                        os.write(master, first)
                        stage = 1
                    if stage == 1 and '비밀번호 확인: '.encode() in output:
                        os.write(master, second)
                        stage = 2
                    if process.poll() is not None:
                        break
                process.wait(timeout=2)
                self.assertEqual(process.returncode, 0 if success else 1)
                self.assertNotIn(PASSWORD, output, 'password must never be echoed')
                self.assertEqual(file.exists(), success)
                if success:
                    # Verify through the real HTTP login handler, not just hash creation.
                    result = subprocess.run([
                        'node', '--experimental-strip-types', '--input-type=module', '-e',
                        "import {createRoomServer} from './server/app.ts';"
                        "import {http} from './tests/account-helpers.ts';"
                        "const s=createRoomServer({file:process.argv[1]+'/rooms.json',accountFile:process.argv[1]+'/accounts.json'});"
                        "try{const r=await http(s,'POST','/api/auth/login',{username:process.argv[2],password:'Test-Password-1234'});"
                        "console.log(JSON.stringify({status:r.status,role:r.body.user?.role}));}finally{s.close();}",
                        directory, username], cwd=ROOT, capture_output=True, text=True, timeout=10)
                    self.assertEqual(result.returncode, 0)
                    self.assertEqual(json.loads(result.stdout), {'status': 200, 'role': 'admin'})
            finally:
                if process.poll() is None:
                    process.kill()
                process.wait()
                os.close(master)

    def test_two_character_korean_admin(self):
        self.check_prompt(PASSWORD + b'\r', PASSWORD + b'\r', username='가람')

    def test_typed(self):
        self.check_prompt(PASSWORD + b'\r', PASSWORD + b'\r')

    def test_bracketed_paste_then_type(self):
        self.check_prompt(b'\x1b[200~' + PASSWORD + b'\x1b[201~\r', PASSWORD + b'\r')

    def test_bracketed_paste_both_then_http_login(self):
        pasted = b'\x1b[200~' + PASSWORD + b'\x1b[201~\r'
        self.check_prompt(pasted, pasted)

    def test_clear_line_and_backspace(self):
        self.check_prompt(b'wrong\x15' + PASSWORD + b'x\x7f\r', PASSWORD + b'\r')

    def test_mismatch_writes_nothing(self):
        self.check_prompt(PASSWORD + b'\r', b'Different-Password-1234\r', False)

    def test_room_store_override_uses_same_account_path(self):
        self.check_prompt(PASSWORD + b'\r', PASSWORD + b'\r', room_override=True)


if __name__ == '__main__':
    unittest.main()
