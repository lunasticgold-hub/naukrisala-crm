export type ConnState = 'not_connected' | 'in_progress' | 'awaiting_test' | 'connected' | 'needs_attention'
export type Conn = {
  state: ConnState; number: string; paused: boolean; last_event: string | null
  via?: 'meta' | 'partner' | null; name?: string | null; error?: string | null; error_at?: string | null; checked_at?: string | null; onboarded_at?: string | null; first_event?: string | null; lead_mode?: 'review' | 'auto'; by?: string | null
  attempt?: { status: string; reason: string | null; step: string | null; at: string } | null
}
export const STATE: Record<ConnState, { label: string; tone: 'grey' | 'blue' | 'amber' | 'green' | 'red' }> = {
  not_connected: { label: 'Not connected', tone: 'grey' }, in_progress: { label: 'Setup in progress', tone: 'blue' }, awaiting_test: { label: 'Awaiting test message', tone: 'amber' },
  connected: { label: 'Connected', tone: 'green' }, needs_attention: { label: 'Needs attention', tone: 'red' },
}
/** Every way it can stop: what happened, and what the Admin does next. */
export const WHY: Record<string, { what: string; next: string }> = {
  cancelled: { what: 'The Meta window was closed before the setup finished.', next: 'Nothing was changed. Press Connect WhatsApp to start again.' },
  popup: { what: 'The browser blocked the Meta window.', next: 'Allow pop-ups for this site, then press the button again.' },
  sdk: { what: 'Meta’s setup window could not load.', next: 'Turn off your ad blocker for this page, check the internet, and reload.' },
  expired: { what: 'This setup was open for more than 30 minutes.', next: 'Start again. Have the business phone ready first.' },
  used: { what: 'This setup was already used or replaced by a newer one.', next: 'Start again.' },
  not_yours: { what: 'Another Admin started this setup.', next: 'Start your own setup.' },
  code_missing: { what: 'Meta did not give the final code.', next: 'Start again and finish every step until the window closes by itself.' },
  code_failed: { what: 'Meta’s final code expired or was refused. It works for 30 seconds only.', next: 'Start again. Keep this page open until it says Awaiting test message.' },
  not_finished: { what: 'The WhatsApp account was not chosen in the Meta window.', next: 'Start again and choose “Connect your existing WhatsApp Business app”.' },
  permission_missing: { what: 'Meta did not give the needed permissions.', next: 'Log in with the Facebook account that manages NaukriSala’s business, and allow both WhatsApp permissions. If the app is still in review at Meta, wait for the approval.' },
  wrong_number: { what: 'A different number was connected. The CRM did not accept it.', next: 'On that phone: WhatsApp Business → Settings → Account → Business Platform → Disconnect. Then start again with the phone that uses +91 81206 94235.' },
  not_business_app: { what: 'This number is not in use in the WhatsApp Business app.', next: 'Open +91 81206 94235 in the green WhatsApp Business app (version 2.24.17 or newer), use it for some days, then start again.' },
  ineligible: { what: 'Meta says this number cannot be connected yet.', next: 'Update the WhatsApp Business app and check that the number has been used in it for some time. Meta’s own message was shown in the window.' },
  subscribe_failed: { what: 'The number is right, but Meta did not start sending messages to the CRM.', next: 'Start again. If it repeats, check that the Meta app is live.' },
  login_expired: { what: 'Meta no longer accepts the saved connection.', next: 'Press Reconnect. Chats, leads and corrections stay.' },
  removed_on_phone: { what: 'The connection was ended on the phone or by Meta.', next: 'Press Reconnect with the business phone in hand. Chats, leads and corrections stay.' },
  phone_inactive: { what: 'WhatsApp Business was not opened on the phone for about 14 days, so Meta ended the connection.', next: 'Open the app on the phone, then press Reconnect.' },
  restricted: { what: 'Meta has limited this WhatsApp account.', next: 'Open WhatsApp Manager at business.facebook.com and read the notice.' },
  meta_unreachable: { what: 'Meta did not answer just now.', next: 'This is not a broken connection. Try again in a few minutes.' },
  meta_error: { what: 'Meta refused the request.', next: 'Try again. If it repeats, tell whoever looks after the CRM the time it happened.' },
  server_unreachable: { what: 'The CRM’s receiving service did not answer.', next: 'Try again in a minute.' },
  not_configured: { what: 'The Meta app is not set up yet.', next: 'Finish the steps under “Before the first connection”.' },
  partner_key_missing: { what: 'The partner’s key is not saved yet.', next: 'Save WHATSAPP_WEBHOOK_KEY in Supabase first.' },
  not_connected: { what: 'WhatsApp is not connected.', next: 'Press Connect WhatsApp.' },
  save_failed: { what: 'The connection could not be saved.', next: 'Start again.' },
}
