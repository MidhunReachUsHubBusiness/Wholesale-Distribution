"""
Transactional team invitation email formatting & delivery using the shared backend email helper.

Security guarantees:
- Only sends to `invitation.invitee_email`.
- Never logs raw invitation tokens, join links, or SMTP credentials.
- Join URLs are constructed exclusively from `settings.FRONTEND_BASE_URL`.
"""

from datetime import timezone as dt_timezone
from urllib.parse import quote

from django.conf import settings
from django.utils.html import escape

from apps.accounts.email import send_transactional_email


def build_invitation_join_link(raw_token: str, *, allow_relative: bool = False) -> str | None:
    """Build invitation join link from configured FRONTEND_BASE_URL (never hard-coded)."""
    base_url = str(getattr(settings, 'FRONTEND_BASE_URL', '') or '').strip().rstrip('/')
    encoded_code = quote(str(raw_token or '').strip(), safe='')
    if base_url:
        return f'{base_url}/businesses/join?code={encoded_code}'
    if allow_relative:
        return f'/businesses/join?code={encoded_code}'
    return None


def send_invitation_email(*, invitation, raw_token: str) -> None:
    """Deliver a team invitation email strictly to `invitation.invitee_email`."""
    tenant_name = invitation.tenant.name
    role_name = invitation.role.name
    inviter_name = invitation.invited_by.full_name or invitation.invited_by.email
    expiry_utc = invitation.expires_at.astimezone(dt_timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    join_link = build_invitation_join_link(raw_token, allow_relative=False)

    personal_message_text = ''
    personal_message_html = ''
    if invitation.message:
        personal_message_text = f'\nMessage from {inviter_name}:\n"{invitation.message}"\n'
        personal_message_html = (
            '<blockquote style="margin: 16px 0; padding: 10px 14px; background: #f8fafc; '
            'border-left: 3px solid #4f46e5; color: #334155; font-style: italic;">'
            f'{escape(invitation.message)}'
            '</blockquote>'
        )

    join_section_text = (
        f'Join link: {join_link}\nInvitation code: {raw_token}\n'
        if join_link
        else f'Invitation code: {raw_token}\nSign in to Vantix Wholesale OS and open Businesses -> Join Business to enter this code.\n'
    )

    text_body = (
        f'Hi {invitation.invitee_name},\n\n'
        f'{inviter_name} has invited you to join {tenant_name} on Vantix Wholesale OS '
        f'as {role_name} ({invitation.department}).\n'
        f'{personal_message_text}\n'
        f'{join_section_text}\n'
        f'This invitation expires on {expiry_utc}.\n\n'
        f'For security, this invitation can only be accepted by {invitation.invitee_email}.\n'
        'If you were not expecting this invitation, you can safely ignore this email.\n'
    )

    safe_invitee_name = escape(invitation.invitee_name)
    safe_inviter = escape(inviter_name)
    safe_tenant = escape(tenant_name)
    safe_role = escape(role_name)
    safe_dept = escape(invitation.department)
    safe_code = escape(raw_token)
    safe_email = escape(invitation.invitee_email)
    safe_expiry = escape(expiry_utc)

    link_html = ''
    if join_link:
        safe_link = escape(join_link)
        link_html = (
            '<p style="margin: 20px 0;">'
            f'<a href="{safe_link}" style="display: inline-block; padding: 10px 18px; '
            'background: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; '
            'font-weight: 600; font-size: 14px;">Accept Invitation &amp; Join Business</a>'
            '</p>'
            f'<p style="font-size: 12px; color: #475569; word-break: break-all;">Or open: {safe_link}</p>'
        )

    html_body = (
        '<div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 560px;">'
        f'<h2 style="margin-bottom: 10px;">You are invited to join {safe_tenant}</h2>'
        f'<p>Hi {safe_invitee_name},</p>'
        f'<p><strong>{safe_inviter}</strong> has invited you to join <strong>{safe_tenant}</strong> '
        f'on Vantix Wholesale OS as <strong>{safe_role}</strong> ({safe_dept}).</p>'
        f'{personal_message_html}'
        f'{link_html}'
        '<div style="margin: 16px 0; padding: 12px 14px; background: #f8fafc; '
        'border: 1px solid #e2e8f0; border-radius: 8px;">'
        '<div style="font-size: 12px; color: #64748b; margin-bottom: 4px;">Invitation Code</div>'
        f'<div style="font-family: monospace; font-size: 14px; font-weight: 700; color: #0f172a;">{safe_code}</div>'
        '</div>'
        f'<p style="font-size: 13px; color: #475569;">Expires on: <strong>{safe_expiry}</strong></p>'
        f'<p style="font-size: 12px; color: #64748b;">For security, this invitation is restricted to {safe_email}. '
        'If you did not expect this invitation, you can safely ignore this email.</p>'
        '</div>'
    )

    send_transactional_email(
        subject=f'Invitation to join {tenant_name} on Vantix Wholesale OS',
        recipient_email=invitation.invitee_email,
        text_body=text_body,
        html_body=html_body,
        context_label='team_invitation',
        user_id=invitation.invited_by_id,
    )
