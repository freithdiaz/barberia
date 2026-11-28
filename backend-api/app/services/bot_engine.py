import hmac
import json
import re
import secrets
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.redis_client import redis_client
from app.models.models import Appointment, Customer, Promotion, Service, Tenant, User
from app.services.booking_service import (
    create_appointment_safe,
    get_available_slots,
    normalize_phone_co,
    upsert_customer,
)
from app.services.whatsapp_adapter import wa_provider
from app.services.ws_manager import ws_manager

BOT_STATE_TTL_SECONDS = 20 * 60  # 20 minutos
OTP_TTL_SECONDS = 5 * 60  # 5 minutos
OTP_MAX_ATTEMPTS = 3
OTP_RATE_LIMIT_MAX = 3
OTP_RATE_LIMIT_WINDOW = 15 * 60  # 15 minutos


def _state_key(tenant_slug: str, state_id: str) -> str:
    return f"wa:bot:state:{tenant_slug}:{state_id}"


def _lid_phone_key(tenant_slug: str, lid_jid: str) -> str:
    return f"wa:lid_phone:{tenant_slug}:{lid_jid}"


def _fmt_cop(amount: int) -> str:
    return f"${amount:,.0f}".replace(",", ".")


async def _get_state(tenant_slug: str, state_id: str) -> dict:
    raw = await redis_client.get(_state_key(tenant_slug, state_id))
    return json.loads(raw) if raw else {"step": "menu"}


async def _set_state(tenant_slug: str, state_id: str, state: dict) -> None:
    await redis_client.set(_state_key(tenant_slug, state_id), json.dumps(state), ex=BOT_STATE_TTL_SECONDS)


async def _clear_state(tenant_slug: str, state_id: str) -> None:
    await redis_client.delete(_state_key(tenant_slug, state_id))


async def _build_main_menu(db: AsyncSession, tenant: Tenant, push_name: str) -> str:
    barbers_res = await db.execute(
        select(User).where(
            User.tenant_id == tenant.id,
            User.role.in_(["barber", "owner"]),
            User.is_active.is_(True),
        )
    )
    barbers = barbers_res.scalars().all()
    all_busy = bool(barbers) and all(b.is_busy for b in barbers)

    busy_banner = ""
    if all_busy:
        busy_banner = (
            "\n⚡ *En este momento estamos en silla atendiendo*, pero nuestro asistente "
            "te agenda al instante segun la disponibilidad real.\n"
        )

    pwa_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/b/{tenant.slug}"
    greeting = f"Hola {push_name}!" if push_name else "¡Hola!"

    return (
        f"{greeting} Bienvenido a *{tenant.name}* 💈\n"
        f"{busy_banner}\n"
        "Responde con el *numero* de la opcion:\n"
        "1️⃣ Agendar cita ahora\n"
        "2️⃣ Ver fila virtual de hoy\n"
        "3️⃣ Catalogo de cortes y precios\n"
        "4️⃣ Promociones activas\n"
        "5️⃣ Mis puntos y proximas citas\n"
        "6️⃣ Cancelar o cambiar mi cita\n\n"
        f"📲 Tambien puedes reservar visualmente en nuestra app:\n{pwa_url}"
    )


async def _send_points_and_appointments(
    db: AsyncSession,
    tenant: Tenant,
    cust: Customer | None,
    reply_target: str,
) -> None:
    if not cust:
        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            "Aun no tienes cortes registrados con este numero. ¡Responde *1* para tu primera cita y empieza a acumular sellos!",
        )
        return

    appts_res = await db.execute(
        select(Appointment)
        .where(
            Appointment.tenant_id == tenant.id,
            Appointment.customer_id == cust.id,
            Appointment.status.in_(["pending", "confirmed"]),
            Appointment.scheduled_at >= datetime.now(),
        )
        .order_by(Appointment.scheduled_at.asc())
        .limit(3)
    )
    upcoming = appts_res.scalars().all()
    lines = [
        f"⭐ *Tarjeta de fidelidad — {cust.name}*",
        f"Llevas *{cust.loyalty_stamps} de {tenant.loyalty_target_cuts}* cortes para tu beneficio.",
    ]
    if upcoming:
        lines.append("\n📅 *Tus proximas citas:*")
        for a in upcoming:
            lines.append(f"• {a.scheduled_at.strftime('%d/%m/%Y %I:%M %p')} ({a.status})")
    else:
        lines.append("\nNo tienes citas futuras. Responde *1* para agendar.")
    await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))


async def _start_manage_appointment(
    db: AsyncSession,
    tenant: Tenant,
    cust: Customer | None,
    state_id: str,
    reply_target: str,
) -> None:
    if not cust:
        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            "No encontramos citas activas con este numero. Escribe *1* para agendar una nueva cita.",
        )
        return

    a_res = await db.execute(
        select(Appointment)
        .where(
            Appointment.tenant_id == tenant.id,
            Appointment.customer_id == cust.id,
            Appointment.status.in_(["pending", "confirmed"]),
            Appointment.scheduled_at >= datetime.now(),
        )
        .order_by(Appointment.scheduled_at.asc())
        .limit(1)
    )
    appt = a_res.scalar_one_or_none()
    if not appt:
        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            "No tienes citas proximas activas para cancelar o cambiar. Escribe *1* para agendar.",
        )
        return

    min_h = tenant.cancel_min_hours or 0
    if min_h > 0 and appt.scheduled_at < datetime.now() + timedelta(hours=min_h):
        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            f"⚠️ Tu cita es el *{appt.scheduled_at.strftime('%d/%m %I:%M %p')}* y solo se puede "
            f"cancelar o cambiar con al menos *{min_h} hora(s)* de anticipacion.",
        )
        return

    await _set_state(
        tenant.slug,
        state_id,
        {"step": "manage_appt", "appointment_id": appt.id},
    )
    await wa_provider.send_message(
        tenant.slug,
        reply_target,
        f"📅 Tu proxima cita es el *{appt.scheduled_at.strftime('%d/%m/%Y %I:%M %p')}*.\n\n"
        "Responde con el numero:\n"
        "1️⃣ Cancelar cita definitivamente\n"
        "2️⃣ Reprogramar para otro horario\n"
        "0️⃣ Volver al menu",
    )


async def handle_incoming_message(
    db: AsyncSession,
    tenant: Tenant,
    from_phone: str,
    push_name: str,
    text: str,
    reply_jid: str | None = None,
) -> None:
    raw_from = (from_phone or "").strip()
    phone = normalize_phone_co(raw_from)
    # Si WhatsApp entrego un @lid, respondemos al JID exacto para evitar envios a numeros inexistentes
    reply_target = reply_jid or (raw_from if raw_from.endswith("@lid") else phone)
    state_id = reply_target

    # Resolver @lid -> telefono real de forma permanente (Redis + respaldo en MariaDB)
    lid_jid = raw_from if raw_from.endswith("@lid") else None
    is_unresolved_lid = False
    if lid_jid:
        linked_phone = await redis_client.get(_lid_phone_key(tenant.slug, lid_jid))
        if linked_phone:
            phone = normalize_phone_co(linked_phone)
        else:
            db_lid_cust = (
                await db.execute(
                    select(Customer).where(
                        Customer.tenant_id == tenant.id,
                        Customer.wa_lid == lid_jid,
                    )
                )
            ).scalar_one_or_none()
            if db_lid_cust:
                phone = normalize_phone_co(db_lid_cust.phone)
                await redis_client.set(_lid_phone_key(tenant.slug, lid_jid), phone)
            else:
                is_unresolved_lid = True

    msg = (text or "").strip()
    lower = msg.lower()

    # Si el dueno activo "Solo responder cuando estoy en silla", respetar esa regla
    if tenant.bot_only_when_busy:
        b_res = await db.execute(
            select(User).where(
                User.tenant_id == tenant.id,
                User.role.in_(["barber", "owner"]),
                User.is_active.is_(True),
            )
        )
        active_barbers = b_res.scalars().all()
        if active_barbers and not all(b.is_busy for b in active_barbers):
            return

    # Reconocer cliente ya registrado para saludarlo por su nombre
    reg_cust = (
        await db.execute(
            select(Customer).where(Customer.tenant_id == tenant.id, Customer.phone == phone)
        )
    ).scalar_one_or_none()
    display_name = (reg_cust.name if reg_cust and reg_cust.name else push_name) or ""

    # Comandos globales para reiniciar conversacion
    if lower in {"hola", "menu", "menú", "inicio", "0", "cancelar", "salir"}:
        await _clear_state(tenant.slug, state_id)
        reply = await _build_main_menu(db, tenant, display_name)
        await wa_provider.send_message(tenant.slug, reply_target, reply)
        return

    # Confirmacion rapida de recordatorios anti-plantones
    if lower in {"confirmo", "confirmar"}:
        if reg_cust:
            a_res = await db.execute(
                select(Appointment)
                .where(
                    Appointment.tenant_id == tenant.id,
                    Appointment.customer_id == reg_cust.id,
                    Appointment.status.in_(["pending", "confirmed"]),
                    Appointment.scheduled_at >= datetime.now(),
                )
                .order_by(Appointment.scheduled_at.asc())
                .limit(1)
            )
            appt = a_res.scalar_one_or_none()
            if appt:
                appt.status = "confirmed"
                await db.commit()
                await wa_provider.send_message(
                    tenant.slug,
                    reply_target,
                    f"✅ ¡Perfecto! Tu cita del *{appt.scheduled_at.strftime('%d/%m %I:%M %p')}* "
                    f"en *{tenant.name}* queda confirmada. ¡Te esperamos!",
                )
                return

    state = await _get_state(tenant.slug, state_id)
    step = state.get("step", "menu")

    # --- VINCULACION SEGURA Y PERMANENTE DE TELEFONO PARA CHATS @lid (CON OTP) ---
    if step == "link_phone":
        digits = re.sub(r"\D", "", msg)
        if len(digits) < 7 or len(digits) > 15:
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                "Por favor escribe solo tu numero de WhatsApp (ej. *3001234567*), o *0* para volver al menu.",
            )
            return

        # Rate-limit por @lid para evitar spam de codigos a terceros
        rate_key = f"wa:otp:rate:{tenant.slug}:{state_id}"
        req_count = await redis_client.incr(rate_key)
        if req_count == 1:
            await redis_client.expire(rate_key, OTP_RATE_LIMIT_WINDOW)
        if req_count > OTP_RATE_LIMIT_MAX:
            await _clear_state(tenant.slug, state_id)
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                "⚠️ Has alcanzado el limite de intentos de verificacion. Intenta de nuevo en 15 minutos.",
            )
            return

        linked_norm = normalize_phone_co(digits)
        cust = (
            await db.execute(
                select(Customer).where(Customer.tenant_id == tenant.id, Customer.phone == linked_norm)
            )
        ).scalar_one_or_none()

        otp_code = f"{secrets.randbelow(1_000_000):06d}"
        if cust:
            try:
                await wa_provider.send_message(
                    tenant.slug,
                    linked_norm,
                    f"🔐 Tu codigo de verificacion para *{tenant.name}* es: *{otp_code}*\n"
                    "Expira en 5 minutos. Si no solicitaste esto, ignora este mensaje.",
                    simulate_typing=False,
                )
            except Exception:
                pass

        await redis_client.set(
            _state_key(tenant.slug, state_id),
            json.dumps(
                {
                    "step": "verify_otp",
                    "pending_phone": linked_norm,
                    "otp_code": otp_code if cust else None,
                    "attempts": 0,
                    "next_action": state.get("next_action"),
                }
            ),
            ex=OTP_TTL_SECONDS,
        )
        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            "🔐 Si ese numero esta registrado en nuestra barberia, acabamos de enviarte un *codigo de 6 digitos* por WhatsApp.\n"
            "Responde con ese codigo aqui para confirmar tu identidad (o escribe *0* para cancelar).",
        )
        return

    if step == "verify_otp":
        expected = state.get("otp_code")
        pending_phone = state.get("pending_phone")
        attempts = int(state.get("attempts", 0))
        code_input = re.sub(r"\D", "", msg)

        if not expected or not pending_phone or not hmac.compare_digest(code_input, str(expected)):
            attempts += 1
            if attempts >= OTP_MAX_ATTEMPTS:
                await _clear_state(tenant.slug, state_id)
                await wa_provider.send_message(
                    tenant.slug,
                    reply_target,
                    "❌ Codigo incorrecto o expirado. Por seguridad se cancelo la verificacion. Escribe *menu* para intentar de nuevo.",
                )
                return

            state["attempts"] = attempts
            await redis_client.set(
                _state_key(tenant.slug, state_id),
                json.dumps(state),
                ex=OTP_TTL_SECONDS,
            )
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                f"⚠️ Codigo incorrecto. Te quedan *{OTP_MAX_ATTEMPTS - attempts}* intento(s) (o escribe *0* para cancelar).",
            )
            return

        await _clear_state(tenant.slug, state_id)
        cust = (
            await db.execute(
                select(Customer).where(Customer.tenant_id == tenant.id, Customer.phone == pending_phone)
            )
        ).scalar_one_or_none()

        # Guardar vinculacion de forma permanente en MariaDB y Redis (sin vencimiento)
        if lid_jid:
            if cust:
                prev_holders = (
                    await db.execute(
                        select(Customer).where(
                            Customer.tenant_id == tenant.id,
                            Customer.wa_lid == lid_jid,
                            Customer.id != cust.id,
                        )
                    )
                ).scalars().all()
                for holder in prev_holders:
                    holder.wa_lid = None
                cust.wa_lid = lid_jid
                await db.commit()
            await redis_client.set(_lid_phone_key(tenant.slug, lid_jid), pending_phone)

        next_action = state.get("next_action")
        if next_action == "5":
            await _send_points_and_appointments(db, tenant, cust, reply_target)
        elif next_action == "6":
            await _start_manage_appointment(db, tenant, cust, state_id, reply_target)
        else:
            reply = await _build_main_menu(db, tenant, cust.name if cust else display_name)
            await wa_provider.send_message(tenant.slug, reply_target, reply)
        return

    # --- PASO 0: MENU PRINCIPAL ---
    if step == "menu":
        if lower == "1":
            srv_res = await db.execute(
                select(Service).where(Service.tenant_id == tenant.id, Service.is_active.is_(True))
            )
            services = srv_res.scalars().all()
            if not services:
                await wa_provider.send_message(
                    tenant.slug, reply_target, "Aun no hay servicios configurados. Escribe *menu* mas tarde."
                )
                return
            lines = ["✂️ *¿Que servicio deseas agendar?*\nResponde con el numero:"]
            srv_ids = []
            for idx, s in enumerate(services, start=1):
                srv_ids.append(s.id)
                lines.append(f"{idx}. {s.name} — *{_fmt_cop(s.price_cop)}* ({s.duration_min} min)")
            lines.append("\n_(Escribe 0 para volver al menu)_")
            await _set_state(tenant.slug, state_id, {"step": "choose_service", "service_ids": srv_ids})
            await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
            return

        if lower == "2":
            today_start = datetime.combine(date.today(), datetime.min.time())
            q_count = (
                await db.execute(
                    select(func.count(Appointment.id)).where(
                        Appointment.tenant_id == tenant.id,
                        Appointment.status == "in_queue",
                        Appointment.created_at >= today_start,
                    )
                )
            ).scalar() or 0
            est_wait = q_count * 20
            pwa_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/b/{tenant.slug}"
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                f"⏳ *Fila virtual en vivo — {tenant.name}*\n"
                f"• Personas esperando ahora: *{q_count}*\n"
                f"• Tiempo estimado: *~{est_wait} min*\n\n"
                f"Toma tu turno desde aqui o escribe *1* para agendar hora exacta:\n{pwa_url}",
            )
            return

        if lower == "3":
            srv_res = await db.execute(
                select(Service).where(Service.tenant_id == tenant.id, Service.is_active.is_(True))
            )
            services = srv_res.scalars().all()
            lines = [f"💈 *Catalogo de {tenant.name}:*"]
            for s in services:
                desc = f" — {s.description}" if s.description else ""
                lines.append(f"• *{s.name}*: {_fmt_cop(s.price_cop)} ({s.duration_min} min){desc}")
            lines.append("\nResponde *1* para agendar tu cita.")
            await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
            return

        if lower == "4":
            promo_res = await db.execute(
                select(Promotion).where(Promotion.tenant_id == tenant.id, Promotion.is_active.is_(True))
            )
            promos = promo_res.scalars().all()
            if not promos:
                await wa_provider.send_message(
                    tenant.slug, reply_target, "Por ahora no tenemos promos activas, pero escribe *1* para agendar."
                )
                return
            lines = [f"🔥 *Promociones activas en {tenant.name}:*"]
            for p in promos:
                badge = f" [{p.discount_text}]" if p.discount_text else ""
                lines.append(f"• *{p.title}*{badge}\n  {p.description or ''}")
            lines.append("\nResponde *1* para apartar tu espacio.")
            await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
            return

        if lower == "5":
            if not reg_cust and is_unresolved_lid:
                await _set_state(tenant.slug, state_id, {"step": "link_phone", "next_action": "5"})
                await wa_provider.send_message(
                    tenant.slug,
                    reply_target,
                    "📱 Para ubicar tus puntos y citas, responde con tu *numero de WhatsApp* (ej. 3001234567).\n"
                    "_(Solo te lo pediremos esta vez)_",
                )
                return
            await _send_points_and_appointments(db, tenant, reg_cust, reply_target)
            return

        if lower == "6" or any(k in lower for k in ("cancelar cita", "reprogramar", "cambiar hora", "cambiar cita")):
            if not reg_cust and is_unresolved_lid:
                await _set_state(tenant.slug, state_id, {"step": "link_phone", "next_action": "6"})
                await wa_provider.send_message(
                    tenant.slug,
                    reply_target,
                    "📱 Para ubicar tu cita activa, responde con tu *numero de WhatsApp* (ej. 3001234567).\n"
                    "_(Solo te lo pediremos esta vez)_",
                )
                return
            await _start_manage_appointment(db, tenant, reg_cust, state_id, reply_target)
            return

        # Cualquier otro texto en menu -> muestra menu
        reply = await _build_main_menu(db, tenant, display_name)
        await wa_provider.send_message(tenant.slug, reply_target, reply)
        return

    # --- GESTIONAR CITA (CANCELAR / REPROGRAMAR) ---
    if step == "manage_appt":
        appt_id = state.get("appointment_id")
        appt = (
            await db.execute(
                select(Appointment).where(
                    Appointment.id == appt_id,
                    Appointment.tenant_id == tenant.id,
                )
            )
        ).scalar_one_or_none()

        if not appt or appt.status not in ("pending", "confirmed"):
            await _clear_state(tenant.slug, state_id)
            await wa_provider.send_message(tenant.slug, reply_target, "Esa cita ya no esta activa. Escribe *menu*.")
            return

        if lower == "1":
            appt.status = "cancelled"
            await db.commit()
            await _clear_state(tenant.slug, state_id)
            await ws_manager.broadcast(
                tenant.slug,
                "appointment.cancelled",
                {"appointment_id": appt.id, "barber_id": appt.barber_id},
            )
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                "✅ Tu cita fue *cancelada* y el horario quedo libre. Cuando gustes volver, escribe *1*.",
            )
            return

        if lower == "2":
            appt.status = "cancelled"
            await db.commit()
            await ws_manager.broadcast(
                tenant.slug,
                "appointment.cancelled",
                {"appointment_id": appt.id, "barber_id": appt.barber_id},
            )
            srv_res = await db.execute(
                select(Service).where(Service.tenant_id == tenant.id, Service.is_active.is_(True))
            )
            services = srv_res.scalars().all()
            lines = ["🔄 *Cita anterior liberada.* Elige el servicio para tu nuevo horario:"]
            srv_ids = []
            for idx, s in enumerate(services, start=1):
                srv_ids.append(s.id)
                lines.append(f"{idx}. {s.name} — *{_fmt_cop(s.price_cop)}* ({s.duration_min} min)")
            lines.append("\n_(Escribe 0 para volver al menu)_")
            await _set_state(tenant.slug, state_id, {"step": "choose_service", "service_ids": srv_ids})
            await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
            return

        await wa_provider.send_message(
            tenant.slug,
            reply_target,
            "Responde *1* para cancelar, *2* para reprogramar o *0* para volver al menu.",
        )
        return

    # --- PASO 1: ELEGIR SERVICIO ---
    if step == "choose_service":
        service_ids = state.get("service_ids", [])
        if not msg.isdigit() or not (1 <= int(msg) <= len(service_ids)):
            await wa_provider.send_message(
                tenant.slug, reply_target, f"Por favor responde con un numero del 1 al {len(service_ids)} (o 0 para menu)."
            )
            return

        chosen_service_id = service_ids[int(msg) - 1]
        barbers_res = await db.execute(
            select(User).where(
                User.tenant_id == tenant.id,
                User.role.in_(["barber", "owner"]),
                User.is_active.is_(True),
            )
        )
        barbers = barbers_res.scalars().all()
        if not barbers:
            await _clear_state(tenant.slug, state_id)
            await wa_provider.send_message(tenant.slug, reply_target, "No hay barberos disponibles en este momento.")
            return

        lines = ["💈 *¿Con que barbero te quieres motilar?*\nResponde con el numero:"]
        barber_ids = []
        for idx, b in enumerate(barbers, start=1):
            barber_ids.append(b.id)
            status_ico = "🔴 En silla" if b.is_busy else "🟢 Disponible"
            lines.append(f"{idx}. {b.name} ({status_ico})")
        lines.append("\n_(Escribe 0 para volver al menu)_")

        await _set_state(
            tenant.slug,
            state_id,
            {"step": "choose_barber", "service_id": chosen_service_id, "barber_ids": barber_ids},
        )
        await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
        return

    # --- PASO 2: ELEGIR BARBERO ---
    if step == "choose_barber":
        barber_ids = state.get("barber_ids", [])
        if not msg.isdigit() or not (1 <= int(msg) <= len(barber_ids)):
            await wa_provider.send_message(
                tenant.slug, reply_target, f"Responde con un numero del 1 al {len(barber_ids)} (o 0 para menu)."
            )
            return

        chosen_barber_id = barber_ids[int(msg) - 1]
        srv = (await db.execute(select(Service).where(Service.id == state["service_id"]))).scalar_one()

        today = date.today()
        tomorrow = today + timedelta(days=1)
        slots_today = await get_available_slots(db, tenant, chosen_barber_id, today, srv.duration_min)
        target_day = today
        slots = slots_today[:8]

        if not slots:
            target_day = tomorrow
            slots = (
                await get_available_slots(db, tenant, chosen_barber_id, tomorrow, srv.duration_min)
            )[:8]

        if not slots:
            await _clear_state(tenant.slug, state_id)
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                "Este barbero tiene agenda llena hoy y manana. Escribe *menu* para intentar con otro barbero.",
            )
            return

        day_label = "HOY" if target_day == today else f"MANANA ({target_day.strftime('%d/%m')})"
        lines = [f"🕒 *Horarios disponibles para {day_label}:*\nResponde con el numero:"]
        for idx, slot in enumerate(slots, start=1):
            lines.append(f"{idx}. {slot}")
        lines.append("\n_(Escribe 0 para cancelar)_")

        await _set_state(
            tenant.slug,
            state_id,
            {
                "step": "choose_slot",
                "service_id": srv.id,
                "barber_id": chosen_barber_id,
                "target_date": target_day.isoformat(),
                "slots": slots,
            },
        )
        await wa_provider.send_message(tenant.slug, reply_target, "\n".join(lines))
        return

    # --- PASO 3: ELEGIR HORARIO Y CONFIRMAR ---
    if step == "choose_slot":
        slots = state.get("slots", [])
        if not msg.isdigit() or not (1 <= int(msg) <= len(slots)):
            await wa_provider.send_message(
                tenant.slug, reply_target, f"Responde con un numero del 1 al {len(slots)} (o 0 para cancelar)."
            )
            return

        chosen_slot = slots[int(msg) - 1]
        target_day = date.fromisoformat(state["target_date"])
        hh, mm = map(int, chosen_slot.split(":"))
        scheduled_dt = datetime(target_day.year, target_day.month, target_day.day, hh, mm)

        try:
            appt, customer, service, barber = await create_appointment_safe(
                db=db,
                tenant=tenant,
                barber_id=state["barber_id"],
                service_id=state["service_id"],
                scheduled_at=scheduled_dt,
                customer_name=display_name or push_name or "Cliente WhatsApp",
                customer_phone=phone,
                source="whatsapp",
            )
            await _clear_state(tenant.slug, state_id)
            await ws_manager.broadcast(
                tenant.slug,
                "appointment.created",
                {
                    "appointment_id": appt.id,
                    "barber_id": barber.id,
                    "customer_name": customer.name,
                    "scheduled_at": appt.scheduled_at.isoformat(),
                    "source": "whatsapp",
                },
            )
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                f"✅ *¡Cita confirmada en {tenant.name}!*\n\n"
                f"✂️ Servicio: *{service.name}* ({_fmt_cop(service.price_cop)})\n"
                f"💈 Barbero: *{barber.name}*\n"
                f"📅 Fecha y hora: *{scheduled_dt.strftime('%d/%m/%Y %I:%M %p')}*\n"
                f"📍 Direccion: {tenant.address or 'Sede principal'}\n\n"
                "Te enviaremos un recordatorio antes de tu turno. ¡Te esperamos!",
            )
        except Exception as exc:
            await _clear_state(tenant.slug, state_id)
            await wa_provider.send_message(
                tenant.slug,
                reply_target,
                f"⚠️ No se pudo apartar ese horario ({getattr(exc, 'detail', str(exc))}). Escribe *1* para elegir otro.",
            )
