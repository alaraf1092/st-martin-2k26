# Telegram setup — "St Martin 2k26" group

The app posts confirmed payments, approved expenses, refunds, reversals, corrections, budget alerts, payment reminders, announcements, schedule changes and the final settlement to your existing Telegram group.

## 1. Create the bot (BotFather)

1. In Telegram, open **@BotFather** (blue tick) and send `/newbot`.
2. Name: `ST. MARTIN 26`. Username: something unique ending in `bot`, for example `stmartin26_tour_bot`.
3. BotFather replies with a **token** like `7123456789:AAH…`. Treat it like a password: don't paste it into the app, GitHub or chats.
4. Optional: `/setuserpic` (use the app icon at `public/icons/icon-512.png`) and `/setdescription`.
5. **Optional, if you'd rather the bot not read group messages:** send `/setprivacy`, choose your bot and select **Enable**. The bot only needs to *send* messages.

## 2. Add the bot to "St Martin 2k26"

1. Open the group → name → **Add members** → search your bot's username → **Add**.
2. If the group restricts who can post, make the bot an **admin** with only **Post messages / Send messages** allowed.

## 3. Get the group chat ID

1. Send any message in the group, for example `hello bot`.
2. Open this in a browser, replacing the token:
   `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`
3. Find `"chat":{"id":-100…,"title":"St Martin 2k26"…}`. The negative number (usually starting `-100`) is your **chat ID**.
   - If the result is empty, send another group message and reload.
   - If the group was upgraded to a supergroup, use the new `-100…` ID.

## 4. Store both values as server secrets

```bash
npx supabase secrets set TELEGRAM_BOT_TOKEN='7123456789:AAH…' TELEGRAM_CHAT_ID='-100…'
npx supabase functions deploy dispatch-notifications --no-verify-jwt
```

They exist only inside the Edge Function environment. They never appear in the browser bundle, GitHub or the database.

## 5. Test

In the app: **Admin → Notifications → Send test**. Within a few seconds the group should receive "✅ Test message from ST. MARTIN '26". The log shows `telegram: sent`, or the exact error from Telegram:

| Log message | Fix |
|---|---|
| `Unauthorized` | Token is wrong. Run `secrets set` again and redeploy. |
| `chat not found` | Wrong chat ID, or the bot isn't in the group. |
| `bot was kicked` / `not enough rights` | Add the bot again, or allow it to post. |
| `Too Many Requests` | Telegram rate limit. It retries automatically. |

## How delivery works

1. A money action commits in the database, and in **the same transaction** a row is written to `notification_events` with a unique key (for example `payment_confirmed:<id>`). If the transaction fails, no event exists.
2. The app pokes the `dispatch-notifications` function, and the scheduler does too, every minute.
3. The function claims events with a lease (two runs can't take the same event), sends **one** Telegram message per event, and records it in `notification_deliveries` (unique per event and channel), so a retry never re-sends a delivered message.
4. Failures back off (30 s, 1 min, 2 min … up to 1 h) for at most 6 attempts. Everything is visible under **Admin → Notifications**.

Members who deny browser notifications still get every update in the Telegram group. To stop Telegram for the whole tour, switch it off in **Admin → Tour → Telegram group notifications**.
