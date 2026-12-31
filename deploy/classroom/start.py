"""Run the disposable demo. Only the core API listens on a public interface."""

import os
import secrets
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import psycopg
from psycopg import sql

PG = next(Path("/usr/lib/postgresql").glob("*/bin/initdb")).parent
PORT = int(os.environ.get("PORT", "10000"))
DIRECTORY = 8201 if PORT == 8200 else 8200


def start_database(folder: Path, env: dict):
    """Use a private socket, a separate migration owner and a restricted application role."""
    password, runtime = secrets.token_hex(24), secrets.token_hex(24)
    secret = folder / "init-password"
    secret.write_text(password + "\n")
    data = folder / "database"
    subprocess.run([PG / "initdb", "-D", data, "--encoding=UTF8", "--locale=C.UTF-8",
                    "--auth=scram-sha-256", "--pwfile", secret, "--no-sync"], check=True, stdout=subprocess.DEVNULL)
    secret.unlink()
    subprocess.run([PG / "pg_ctl", "-D", data, "-w", "-o",
                    f"-h '' -k {folder} -c shared_buffers=16MB -c max_connections=24 -c work_mem=1MB",
                    "start"], check=True)
    with psycopg.connect(host=str(folder), user="postgres", password=password, dbname="postgres") as db:
        db.execute(sql.SQL("CREATE ROLE dailyhello_app LOGIN PASSWORD {}").format(sql.Literal(runtime)))
    suffix = f"@/postgres?host={folder}"
    env["DATABASE_OWNER_URL"] = f"postgresql+psycopg://postgres:{password}{suffix}"
    env["DATABASE_URL"] = f"postgresql+psycopg://dailyhello_app:{runtime}{suffix}"


def shutdown(*_):
    raise SystemExit(0)


def serve(folder: Path):
    env = dict(os.environ, CLASSROOM="true", DEMO_MODE="true", SECRET_KEY=secrets.token_hex(32),
               FRONTEND_ORIGIN=os.environ.get("RENDER_EXTERNAL_URL", f"http://127.0.0.1:{PORT}"),
               HAWKER_DIRECTORY_URL=f"http://127.0.0.1:{DIRECTORY}")
    if len(env.get("SERVICE_TOKEN", "")) < 32 or not env.get("CLASSROOM_PASSWORD") or not env.get("CLASSROOM_PIN"):
        raise RuntimeError("Configure private demo access and the service token before startup.")
    start_database(folder, env)
    subprocess.run(["alembic", "upgrade", "head"], env=env, check=True)
    subprocess.run([sys.executable, "-m", "app.seed.reset_demo"], env=env, check=True)
    # Two application packages named 'app' stay isolated in different working directories.
    directory_env = {"PATH": env["PATH"], "SERVICE_TOKEN": env["SERVICE_TOKEN"], "PYTHONDONTWRITEBYTECODE": "1"}
    services = []
    try:
        services.append(subprocess.Popen(["uvicorn", "app.main:create_app", "--factory", "--host", "127.0.0.1",
                                          "--port", str(DIRECTORY), "--no-access-log"],
                                         cwd="/srv/directory", env=directory_env))
        services.append(subprocess.Popen(["uvicorn", "classroom:app", "--host", "0.0.0.0",
                                          "--port", str(PORT), "--no-access-log"], env=env))
        while all(service.poll() is None for service in services):
            time.sleep(1)
        raise RuntimeError("A classroom service stopped unexpectedly.")
    finally:
        for service in services:
            service.terminate()
        for service in services:
            try:
                service.wait(timeout=6)
            except subprocess.TimeoutExpired:
                service.kill()
                service.wait()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, shutdown)
    with tempfile.TemporaryDirectory(prefix="dailyhello-") as directory:
        folder = Path(directory)
        try:
            serve(folder)
        finally:
            if (folder / "database/postmaster.pid").exists():
                subprocess.run([PG / "pg_ctl", "-D", folder / "database", "-m", "fast", "-w", "stop"])
