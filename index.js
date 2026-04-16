require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");

// Bot sozlamalari
const TOKEN = process.env.BOT_TOKEN;
const COOLDOWN_TIME = 15000; // 15 soniya
const MAX_RETRIES = 3;

// Cooldown saqlash uchun Map
const userCooldowns = new Map();

/**
 * IPv6 xatolarini (ETIMEDOUT) oldini olish uchun IPv4 majburlash.
 * node-telegram-bot-api 'request' kutubxonasidan foydalanadi (deprecated bo'lsa ham).
 */
const bot = new TelegramBot(TOKEN, {
    polling: true,
    request: {
        agentOptions: {
            family: 4 // FAQAT IPv4 ulanishni majburlash
        }
    }
});

// --- Yordamchi Funksiyalar ---

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Tasodifiy son (seed) yaratish
 */
const getRandomSeed = () => Math.floor(Math.random() * 1000000);

/**
 * Pollinations URL manzilini qurish
 */
const buildImageUrl = (prompt) => {
    const encodedPrompt = encodeURIComponent(prompt);
    const seed = getRandomSeed();
    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
};

/**
 * Rasm Bufferini yuklab olish (Retry mexanizmi bilan)
 */
async function generateImageBuffer(prompt, retries = MAX_RETRIES) {
    const url = buildImageUrl(prompt);
    
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch (error) {
            console.error(`Urinish ${i + 1} muvaffaqiyatsiz:`, error.message);
            if (i === retries - 1) throw error;
            await sleep(2000 * (i + 1)); // Eksponensial kutish
        }
    }
}

/**
 * Cooldown tekshiruvi
 */
function checkCooldown(userId) {
    const now = Date.now();
    if (userCooldowns.has(userId)) {
        const lastTime = userCooldowns.get(userId);
        const timeLeft = (lastTime + COOLDOWN_TIME) - now;
        if (timeLeft > 0) {
            return Math.ceil(timeLeft / 1000);
        }
    }
    userCooldowns.set(userId, now);
    return 0;
}

/**
 * Asosiy Prompt ishlov beruvchi
 */
async function handlePrompt(msg, prompt) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    if (!prompt || prompt.length < 3) {
        return bot.sendMessage(chatId, "Iltimos, rasm chizish uchun batafsilroq matn yuboring.");
    }

    const waitSeconds = checkCooldown(userId);
    if (waitSeconds > 0) {
        return bot.sendMessage(chatId, `⚠️ Iltimos, biroz kuting. Keyingi rasm uchun ${waitSeconds} soniya qoldi.`);
    }

    const statusMsg = await bot.sendMessage(chatId, "🎨 Rasm tayyorlanmoqda, iltimos kuting...");

    try {
        const imageBuffer = await generateImageBuffer(prompt);
        
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✅ Natija: "${prompt}"\n\n@${bot.options.username || 'bot'} orqali yaratildi`,
            reply_to_message_id: msg.message_id
        });
        
        // Status xabarini o'chirish
        bot.deleteMessage(chatId, statusMsg.message_id).catch(() => {});

    } catch (error) {
        console.error("Xatolik rasm yuborishda:", error);
        bot.editMessageText("❌ Kechirasiz, rasm yaratishda xatolik yuz berdi. Keyinroq qayta urinib ko'ring.", {
            chat_id: chatId,
            message_id: statusMsg.message_id
        });
    }
}

// --- Bot Komandalari ---

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, "Assalomu alaykum! Men rasm chizuvchi botman.\n\nShunchaki matn yuboring yoki /img buyrug'idan foydalaning.");
});

bot.onText(/\/help/, (msg) => {
    bot.sendMessage(msg.chat.id, "Botdan foydalanish:\n1. Shunchaki rasm ta'rifini yuboring.\n2. Yoki /img [ta'rif] ko'rinishida yozing.\n\nMisol: /img space cat playing guitar");
});

bot.onText(/\/img (.+)/, (msg, match) => {
    handlePrompt(msg, match[1]);
});

// Matnli xabarlarni tutish (Komandalar bo'lmagan holatda)
bot.on('message', (msg) => {
    if (msg.text && !msg.text.startsWith('/')) {
        handlePrompt(msg, msg.text);
    }
});

// --- Xatolar bilan ishlash ---

bot.on('polling_error', (error) => {
    // ETIMEDOUT IPv6 xatosi kelsa ham bu yerda log qilinadi, lekin family: 4 buni kamaytiradi
    console.error(`[Polling Error]: ${error.code} - ${error.message}`);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
});

console.log("Bot muvaffaqiyatli ishga tushdi...");