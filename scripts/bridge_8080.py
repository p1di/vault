import asyncio
import sys

async def handle_client(reader, writer):
    remote_reader, remote_writer = None, None
    for host in ["::1", "172.25.163.149", "localhost"]:
        try:
            remote_reader, remote_writer = await asyncio.open_connection(host, 8080)
            break
        except Exception:
            continue

    if not remote_reader or not remote_writer:
        writer.close()
        return

    async def forward(src, dst):
        try:
            while True:
                data = await src.read(65536)
                if not data:
                    break
                dst.write(data)
                await dst.drain()
        except Exception:
            pass
        finally:
            try:
                dst.close()
            except Exception:
                pass

    try:
        await asyncio.gather(
            forward(reader, remote_writer),
            forward(remote_reader, writer),
            return_exceptions=True
        )
    except Exception:
        pass

async def main():
    server = await asyncio.start_server(handle_client, "127.0.0.1", 8080)
    print("Bridge listening on 127.0.0.1:8080 -> forwarding to Vault in WSL on port 8080", flush=True)
    async with server:
        await server.serve_forever()

if __name__ == "__main__":
    asyncio.run(main())
