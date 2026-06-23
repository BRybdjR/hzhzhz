const express = require('express');
const axios = require('axios');
const { Telegraf, Markup } = require('telegraf');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { NewMessage } = require('telegram/events');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// --- Environment Variables ---
const PORT = process.env.PORT || 3000;
const RENDER_EXTERNAL_URL = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
const BOT_TOKEN = process.env.BOT_TOKEN || "DUMMY_TOKEN";
const ADMIN_ID = process.env.ADMIN_ID;
const TELEGRAM_API_ID = parseInt(process.env.TELEGRAM_API_ID || "0");
const TELEGRAM_API_HASH = process.env.TELEGRAM_API_HASH || "DUMMY_HASH";
const TELEGRAM_STRING_SESSION = process.env.TELEGRAM_STRING_SESSION || "";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "DUMMY_KEY";

// --- Global State ---
let state = {
    donorChannels: [],
    targetChannel: "",
    isPoachingActive: true,
    aiStyle: "Брутальный",
    statsCount: 0,
    processedMessages: new Set(),
    adminState: {} // Tracks next message input context
};

// --- Initialization ---
const bot = new Telegraf(BOT_TOKEN);
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// --- Prompts ---
const AI_PROMPTS = {
    "Брутальный": "Перепиши этот пост для Telegram-канала в дерзком, хайповом, энергичном и сочном стиле. Используй цепляющий кликбейт-заголовок, добавь подходящие эмодзи, сделай текст максимально вовлекающим.",
    "Инсайдер": "Перепиши этот пост в стиле эксклюзивного инсайда или секретного слива. Тон серьезный, интригующий, создающий ощущение срочности и приватности.",
    "Минимализм": "Максимально сожми этот текст до чистых фактов в стиле Apple. Коротко, емко, без лишней воды и длинных рассуждений."
};
const GUARDRAIL = "СТРОГО запрещено оставлять чужие рекламные ссылки, упоминания брендов конкурентов или оригинальные метки каналов. Ответ должен содержать только готовый переписанный текст на русском языке.";

// --- Admin Panel Functions ---
const getMainMenu = () => {
    const text = `⚙️ *Панель управления Трафик-Браконьером*\n\n📊 Статус: ${state.isPoachingActive ? 'ВКЛ' : 'ВЫКЛ'}\n🎯 Целевой канал: ${state.targetChannel || 'Не задан'}\n🧠 Стиль ИИ: ${state.aiStyle}\n📈 Обработано постов: ${state.statsCount}`;

    const buttons = Markup.inlineKeyboard([
        [Markup.button.callback('📊 Статистика', 'menu_stats')],
        [Markup.button.callback('📢 Каналы-Доноры', 'menu_donors')],
        [Markup.button.callback('🎯 Целевой Канал', 'menu_target')],
        [Markup.button.callback('⚙️ Режим ИИ', 'menu_ai')],
        [Markup.button.callback(`🛑 ТУМБЛЕР: ${state.isPoachingActive ? 'ВЫКЛ' : 'ВКЛ'}`, 'menu_toggle')]
    ]);
    return { text, buttons };
};

// Telegraf Handlers
bot.command('admin', (ctx) => {
    if (ADMIN_ID && ctx.from.id.toString() !== ADMIN_ID) return;
    state.adminState[ctx.from.id] = null;
    const menu = getMainMenu();
    ctx.reply(menu.text, { parse_mode: 'Markdown', ...menu.buttons });
});

bot.action('menu_stats', (ctx) => {
    ctx.answerCbQuery(`Всего обработано постов: ${state.statsCount}`, { show_alert: true });
});

bot.action('menu_toggle', (ctx) => {
    state.isPoachingActive = !state.isPoachingActive;
    const menu = getMainMenu();
    ctx.editMessageText(menu.text, { parse_mode: 'Markdown', ...menu.buttons }).catch(() => {});
    ctx.answerCbQuery(`Статус изменен на ${state.isPoachingActive ? 'ВКЛ' : 'ВЫКЛ'}`);
});

bot.action('menu_donors', (ctx) => {
    let text = '📢 *Каналы-Доноры*\n\n';
    if (state.donorChannels.length === 0) {
        text += 'Список пуст.';
    } else {
        state.donorChannels.forEach((ch, idx) => {
            text += `${idx + 1}. ${ch}\n`;
        });
    }
    const buttons = Markup.inlineKeyboard([
        [Markup.button.callback('➕ Добавить донора', 'donor_add'), Markup.button.callback('❌ Удалить донора', 'donor_remove')],
        [Markup.button.callback('🔙 Назад', 'menu_main')]
    ]);
    ctx.editMessageText(text, { parse_mode: 'Markdown', ...buttons }).catch(() => {});
    ctx.answerCbQuery();
});

bot.action('donor_add', (ctx) => {
    state.adminState[ctx.from.id] = 'awaiting_donor_add';
    ctx.reply('Отправьте юзернейм или ID канала-донора (например, @durov или -10012345678):');
    ctx.answerCbQuery();
});

bot.action('donor_remove', (ctx) => {
    state.adminState[ctx.from.id] = 'awaiting_donor_remove';
    ctx.reply('Отправьте юзернейм или ID канала-донора для удаления:');
    ctx.answerCbQuery();
});

bot.action('menu_target', (ctx) => {
    state.adminState[ctx.from.id] = 'awaiting_target';
    ctx.reply('Отправьте юзернейм или ID целевого канала:');
    ctx.answerCbQuery();
});

bot.action('menu_ai', (ctx) => {
    const buttons = Markup.inlineKeyboard([
        [Markup.button.callback('Брутальный', 'ai_brutal')],
        [Markup.button.callback('Инсайдер', 'ai_insider')],
        [Markup.button.callback('Минимализм', 'ai_minimal')],
        [Markup.button.callback('🔙 Назад', 'menu_main')]
    ]);
    ctx.editMessageText(`Текущий стиль ИИ: ${state.aiStyle}\nВыберите новый стиль:`, buttons).catch(() => {});
    ctx.answerCbQuery();
});

bot.action('ai_brutal', (ctx) => { state.aiStyle = 'Брутальный'; const menu = getMainMenu(); ctx.editMessageText(menu.text, { parse_mode: 'Markdown', ...menu.buttons }).catch(() => {}); ctx.answerCbQuery(); });
bot.action('ai_insider', (ctx) => { state.aiStyle = 'Инсайдер'; const menu = getMainMenu(); ctx.editMessageText(menu.text, { parse_mode: 'Markdown', ...menu.buttons }).catch(() => {}); ctx.answerCbQuery(); });
bot.action('ai_minimal', (ctx) => { state.aiStyle = 'Минимализм'; const menu = getMainMenu(); ctx.editMessageText(menu.text, { parse_mode: 'Markdown', ...menu.buttons }).catch(() => {}); ctx.answerCbQuery(); });

bot.action('menu_main', (ctx) => {
    const menu = getMainMenu();
    ctx.editMessageText(menu.text, { parse_mode: 'Markdown', ...menu.buttons }).catch(() => {});
    ctx.answerCbQuery();
});

bot.on('text', (ctx) => {
    const adminId = ctx.from.id;
    if (ADMIN_ID && adminId.toString() !== ADMIN_ID) return;

    const currentState = state.adminState[adminId];

    if (currentState === 'awaiting_donor_add') {
        const donor = ctx.message.text.trim();
        if (!state.donorChannels.includes(donor)) {
            state.donorChannels.push(donor);
        }
        state.adminState[adminId] = null;
        ctx.reply(`✅ Донор ${donor} добавлен.`);
    } else if (currentState === 'awaiting_donor_remove') {
        const donor = ctx.message.text.trim();
        state.donorChannels = state.donorChannels.filter(d => d !== donor);
        state.adminState[adminId] = null;
        ctx.reply(`✅ Донор ${donor} удален.`);
    } else if (currentState === 'awaiting_target') {
        state.targetChannel = ctx.message.text.trim();
        state.adminState[adminId] = null;
        ctx.reply(`✅ Целевой канал установлен: ${state.targetChannel}`);
    }
});

// --- Sanitization & AI Logic ---
const sanitizeText = (text) => {
    if (!text) return "";
    text = text.replace(/https?:\/\/[^\s]+/g, '');
    text = text.replace(/@[a-zA-Z0-9_]+/g, '');
    text = text.replace(/t\.me\/[^\s]+/g, '');
    return text.trim();
};

const processMessageWithAI = async (text) => {
    if (!text) return null;
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
        const promptText = `${AI_PROMPTS[state.aiStyle]}\n${GUARDRAIL}\n\nОригинальный текст:\n${text}`;
        const result = await model.generateContent(promptText);
        const response = await result.response;
        return response.text();
    } catch (e) {
        throw new Error(`AI Error: ${e.message}`);
    }
};

// --- GramJS Userbot ---
const startUserbot = async () => {
    if (!TELEGRAM_API_ID || TELEGRAM_API_HASH === "DUMMY_HASH" || !TELEGRAM_STRING_SESSION) {
        console.error("Missing Telegram API credentials for userbot.");
        return;
    }
    const client = new TelegramClient(new StringSession(TELEGRAM_STRING_SESSION), TELEGRAM_API_ID, TELEGRAM_API_HASH, {
        connectionRetries: 5,
    });

    await client.connect();
    console.log("Userbot connected.");

    client.addEventHandler(async (event) => {
        if (!state.isPoachingActive) return;

        const message = event.message;
        const chatId = message.chatId ? message.chatId.toString() : null;
        const chatInfo = await message.getChat().catch(() => null);
        const username = chatInfo && chatInfo.username ? `@${chatInfo.username}` : null;

        let isDonor = false;
        if (chatId && state.donorChannels.includes(chatId)) isDonor = true;
        if (username && state.donorChannels.includes(username)) isDonor = true;

        if (!isDonor) return;

        const msgId = `${chatId}_${message.id}`;
        if (state.processedMessages.has(msgId)) return;
        state.processedMessages.add(msgId);

        if (state.processedMessages.size > 10000) {
             const iterator = state.processedMessages.values();
             state.processedMessages.delete(iterator.next().value);
        }

        try {
            const rawText = message.message;
            const cleanedText = sanitizeText(rawText);

            if (cleanedText.length > 10 && state.targetChannel) {
                const rewrittenText = await processMessageWithAI(cleanedText);
                if (rewrittenText) {
                    await bot.telegram.sendMessage(state.targetChannel, rewrittenText);
                    state.statsCount++;
                }
            }
        } catch (err) {
            console.error("Error processing message:", err);
            sendAdminAlert(`⚠️ Ошибка при обработке сообщения: ${err.message}`);
        }

    }, new NewMessage({}));
};

// --- Error Handling & Anti-Sleep ---
const sendAdminAlert = (msg) => {
    if (ADMIN_ID) {
        bot.telegram.sendMessage(ADMIN_ID, msg).catch(() => {});
    }
};

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
    sendAdminAlert(`🔥 Критическая ошибка: ${err.message}`);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    sendAdminAlert(`🔥 Необработанное обещание: ${reason}`);
});

// --- Express App ---
const app = express();
app.get('/', (req, res) => res.send('Traffic Poacher Ultimate is running'));

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);

    // Anti-sleep loop
    setInterval(() => {
        if (RENDER_EXTERNAL_URL) {
            axios.get(RENDER_EXTERNAL_URL).catch(() => {});
        }
    }, 5 * 60 * 1000); // 5 minutes
});

// Start bots if not dummy tokens
if (BOT_TOKEN !== "DUMMY_TOKEN") {
    bot.launch().then(() => console.log('Admin bot launched.')).catch(console.error);
} else {
    console.log('Bot token missing. Skipping Telegraf bot launch.');
}

startUserbot().catch(err => console.error("Userbot start error:", err));

// Enable graceful stop
process.once('SIGINT', () => { bot.stop('SIGINT'); process.exit(0); });
process.once('SIGTERM', () => { bot.stop('SIGTERM'); process.exit(0); });
