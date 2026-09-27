"""Canlı olay dağıtımı: bağlı tüm ekranlara {"type": ..., "state": ...} mesajları gönderir.

Her istemcinin kendi kuyruğu vardır; yavaş bir istemci diğerlerini bekletmez.
Kuyruk dolarsa en eski mesaj atılır (en güncel durum önemlidir).
"""
import asyncio

_clients: set = set()
_loop = None                     # kuyrukların ait olduğu olay döngüsü


def subscribe():
    global _loop
    _loop = asyncio.get_running_loop()
    queue = asyncio.Queue(maxsize=100)
    _clients.add(queue)
    return queue


def unsubscribe(queue):
    _clients.discard(queue)


def publish(type_, state):
    """Her yerden çağrılabilir: başka bir iş parçacığından (asyncio.to_thread) gelirse olay döngüsüne devredilir
    (asyncio.Queue iş parçacığı güvenli değildir)."""
    msg = {"type": type_, "state": state}
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if _loop is not None and running is not _loop:
        _loop.call_soon_threadsafe(_deliver, msg)
        return
    _deliver(msg)


def _deliver(msg):
    for queue in list(_clients):
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(msg)
