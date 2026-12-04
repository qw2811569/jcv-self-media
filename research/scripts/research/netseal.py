"""RS-74 離線測試共用的斷網封條：DNS 與 socket 連線一律在 Python 層攔下，不碰底層 `_socket`。

用法（測試檔最上方、載入任何候選模組之前）：

    import netseal
    netseal.seal()
    with netseal.load_phase():
        import 候選模組          # 載入期間的嘗試記進 LOAD_ATTEMPTS，之後不會被清掉

- 每次嘗試記一筆再丟 `NetworkAttempt`（繼承 BaseException，`except Exception` 吞不掉）。
- `SealedCase`：每個測試只看自己開始後新增的嘗試，不清除任何紀錄；`LoadPhaseCheck` 另判載入期間的
  嘗試。候選程式就算用 `except BaseException` 吞掉，整套測試仍會失敗。
- 只替換 `socket` 模組的公開函式與 `socket.socket.connect*`；被攔的呼叫不會往下走到 `_socket`。
"""

from __future__ import annotations

import contextlib
import socket
import unittest

ATTEMPTS: list = []
LOAD_ATTEMPTS: list = []
_FUNCTIONS = ("getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr", "create_connection")
_METHODS = ("connect", "connect_ex")
_originals: dict = {}


class NetworkAttempt(BaseException):
    pass


def _refuse(*args, **kwargs):
    ATTEMPTS.append(repr(args[:2])[:120])
    raise NetworkAttempt("RS-74 測試禁止 DNS／socket 連線")


def sealed() -> bool:
    return socket.getaddrinfo is _refuse


def seal() -> None:
    if sealed():
        return
    for name in _FUNCTIONS:
        _originals.setdefault(("f", name), getattr(socket, name))
        setattr(socket, name, _refuse)
    for name in _METHODS:
        _originals.setdefault(("m", name), getattr(socket.socket, name))
        setattr(socket.socket, name, _refuse)


def unseal() -> None:
    for (kind, name), value in _originals.items():
        setattr(socket if kind == "f" else socket.socket, name, value)


@contextlib.contextmanager
def load_phase():
    """載入候選模組的區段：必須已 seal；區段內新增的嘗試永久記進 LOAD_ATTEMPTS。"""
    if not sealed():
        raise RuntimeError("load_phase 前必須先 seal()")
    start = len(ATTEMPTS)
    try:
        yield
    finally:
        LOAD_ATTEMPTS.extend(ATTEMPTS[start:])


@contextlib.contextmanager
def expected_attempts(record):
    """只給驗封條本身的測例用：區段內刻意的嘗試移進 record，不算外洩。"""
    start = len(ATTEMPTS)
    try:
        yield
    finally:
        record.extend(ATTEMPTS[start:])
        del ATTEMPTS[start:]


class SealedCase(unittest.TestCase):
    def setUp(self):
        super().setUp()
        self._network_mark = len(ATTEMPTS)
        self.addCleanup(self._no_network_attempts)

    def _no_network_attempts(self):
        self.assertTrue(sealed(), "測試期間封條被拆掉")
        self.assertEqual(ATTEMPTS[self._network_mark:], [], "測試中出現 DNS／socket 連線嘗試")


class LoadPhaseCheck:
    """mixin：測試檔自己定義 `class LoadPhase(netseal.LoadPhaseCheck, netseal.SealedCase)`，
    讓這一項歸在該測試模組底下（吃得到它的 setUpModule）。"""

    def test_no_network_attempts_while_loading_candidates(self):
        self.assertEqual(LOAD_ATTEMPTS, [], "載入候選模組時出現 DNS／socket 連線嘗試")
