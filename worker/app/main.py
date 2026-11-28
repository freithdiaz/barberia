import asyncio
import logging
import signal
from datetime import datetime, timezone
from typing import Awaitable, Callable

from app.config import settings
from app.db import engine, redis_client
from app.jobs.broadcasts import run_broadcast_consumer
from app.jobs.reactivation import run_reactivation_once
from app.jobs.reminders import run_reminders_once
from app.jobs.surveys import run_surveys_once
from app.jobs.trials import run_trial_checks_once

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("worker.main")


async def run_periodic_job(
    name: str,
    interval_sec: int,
    fn: Callable[[], Awaitable],
    stop_event: asyncio.Event,
    initial_delay_sec: int = 10,
) -> None:
    logger.info("Tarea programada '%s' registrada (cada %ss)", name, interval_sec)
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=initial_delay_sec)
        return
    except asyncio.TimeoutError:
        pass

    while not stop_event.is_set():
        try:
            await fn()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.exception("Error ejecutando tarea '%s': %s", name, exc)

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_sec)
        except asyncio.TimeoutError:
            pass


async def run_heartbeat(stop_event: asyncio.Event) -> None:
    """Escribe pulso en Redis DB 1 cada 30s para verificar que el worker esta vivo."""
    while not stop_event.is_set():
        try:
            now_iso = datetime.now(timezone.utc).isoformat()
            await redis_client.set("worker:heartbeat", now_iso, ex=90)
        except Exception as exc:
            logger.warning("No se pudo escribir heartbeat en Redis: %s", exc)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=30)
        except asyncio.TimeoutError:
            pass


async def main() -> None:
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    def _signal_handler() -> None:
        logger.info("Senal de apagado recibida. Deteniendo worker...")
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _signal_handler)
        except NotImplementedError:
            pass

    logger.info(
        "Iniciando Barberia SaaS Worker (Parte 3) | delay difusion=%s-%ss | limite diario=%s/tenant",
        settings.BROADCAST_MIN_DELAY_SEC,
        settings.BROADCAST_MAX_DELAY_SEC,
        settings.DAILY_BROADCAST_LIMIT_PER_TENANT,
    )

    tasks = [
        asyncio.create_task(run_heartbeat(stop_event), name="heartbeat"),
        asyncio.create_task(run_broadcast_consumer(stop_event), name="broadcasts"),
        asyncio.create_task(
            run_periodic_job(
                "reminders_3h_10m",
                settings.REMINDER_INTERVAL_SEC,
                run_reminders_once,
                stop_event,
                initial_delay_sec=15,
            ),
            name="reminders_3h_10m",
        ),
        asyncio.create_task(
            run_periodic_job(
                "post_cut_surveys",
                settings.SURVEY_INTERVAL_SEC,
                run_surveys_once,
                stop_event,
                initial_delay_sec=30,
            ),
            name="post_cut_surveys",
        ),
        asyncio.create_task(
            run_periodic_job(
                "reactivation_18d",
                settings.REACTIVATION_INTERVAL_SEC,
                run_reactivation_once,
                stop_event,
                initial_delay_sec=45,
            ),
            name="reactivation_18d",
        ),
        asyncio.create_task(
            run_periodic_job(
                "trial_checks",
                settings.TRIAL_CHECK_INTERVAL_SEC,
                run_trial_checks_once,
                stop_event,
                initial_delay_sec=60,
            ),
            name="trial_checks",
        ),
    ]

    await stop_event.wait()

    for t in tasks:
        t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)

    await redis_client.aclose()
    await engine.dispose()
    logger.info("Worker detenido limpiamente.")


if __name__ == "__main__":
    asyncio.run(main())
