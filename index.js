require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");

// Bot tokenini tekshirish
const token = process.env.BOT_TOKEN;
if (!token) {
    console.error("XATO: BOT_TOKEN .env faylida ko'rsatilmagan!");
    process.exit(1);
}

// IPv6 ETIMEDOUT xatosini oldini olish uchun request sozlamalari
const botOptions = {
    polling: true,
    request: {
        agentOptions: {
            family: 4 // Faqat IPv4 ulanishni majburlash
        }
    }
};

const bot = new TelegramBot(token, botOptions);

// Foydalanuvchilar cooldown vaqti (userId: timestamp)
const cooldowns = new Map();
const COOLDOWN_TIME = 15000; // 15 soniya

/**
 * Ma'lum vaqt kutish funksiyasi
 * @param {number} ms 
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Pollinations AI uchun URL yaratish
 * @param {string} prompt 
 */
function buildImageUrl(prompt) {
    const seed = Math.floor(Math.random() * 1000000);
    const encodedPrompt = encodeURIComponent(prompt);
    // nologo=true va enhance=true parametrlari bilan
    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
}

/**
 * Rasmni yuklab olish va Bufferga o'tkazish (Retry mexanizmi bilan)
 * @param {string} prompt 
 * @param {number} retries 
 */
async function generateImageBuffer(prompt, retries = 3) {
    const url = buildImageUrl(prompt);
    
    for (let i = 0; i < retries; i++) {
        try {
            // Node.js 18+ built-in fetch
            const response = await fetch(url);
            
            if (!response.ok) throw new Error(`HTTP xatosi: ${response.status}`);
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch (error) {
            console.error(`Retry ${i + 1} muvaffaqiyatsiz: ${error.message}`);
            if (i === retries - 1) throw error;
            await sleep(2000); // 2 soniya kutib qayta urinish
        }
    }
}

/**
 * Cooldown tekshirish
 * @param {number} userId 
 */
function checkCooldown(userId) {
    const now = Date.now();
    const lastTime = cooldowns.get(userId) || 0;
    
    if (now - lastTime < COOLDOWN_TIME) {
        const remaining = Math.ceil((COOLDOWN_TIME - (now - lastTime)) / 1000);
        return { isLimited: true, remaining };
    }
    
    cooldowns.set(userId, now);
    return { isLimited: false };
}

/**
 * Rasm so'rovini qayta ishlash
 */
async function handlePrompt(msg, prompt) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    // Prompt bo'sh emasligini tekshirish
    if (!prompt || prompt.length < 2) {
        return bot.sendMessage(chatId, "Iltimos, rasm chizish uchun matn (prompt) yuboring.");
    }

    // Cooldown tekshirish
    const cooldownStatus = checkCooldown(userId);
    if (cooldownStatus.isLimited) {
        return bot.sendMessage(chatId, `⚠️ Biroz kuting! Keyingi rasmni ${cooldownStatus.remaining} soniyadan so'ng so'rashingiz mumkin.`);
    }

    const waitMsg = await bot.sendMessage(chatId, "🎨 Rasm tayyorlanmoqda, iltimos kuting...");

    try {
        const imageBuffer = await generateImageBuffer(prompt);
        
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✅ Tayyor! \nPrompt: ${prompt}`,
            reply_to_message_id: msg.message_id
        });
    } catch (error) {
        console.error("Generatsiya xatosi:", error);
        bot.sendMessage(chatId, "❌ Kechirasiz, rasm yaratishda xatolik yuz berdi. Keyinroq urinib ko'ring.");
    } finally {
        // "Kuting" xabarini o'chirish
        bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    }
}

// --- Bot Komandalari ---

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, "Salom! Men AI rasm generator botman. \n\nIstagan narsangizni yozing yoki /img komandasidan foydalaning, men uni chizib beraman.");
});

bot.onText(/\/help/, (msg) => {
    bot.sendMessage(msg.chat.id, "Qanday foydalanish: \n1. Shunchaki matn yuboring (Masalan: 'Kosmosdagi mushuk') \n2. Yoki /img komandasi bilan yozing \n\nHar bir rasm orasida 15 soniya kutishingiz kerak.");
});

// /img komandasi uchun
bot.onText(/\/img (.+)/, (msg, match) => {
    handlePrompt(msg, match[1]);
});

// Har qanday matnli xabar uchun (komandalardan tashqari)
bot.on('message', (msg) => {
    if (msg.text && !msg.text.startsWith('/')) {
        handlePrompt(msg, msg.text);
    }
});

// --- Xatolarni boshqarish ---

bot.on('polling_error', (error) => {
    // IPv6 xatosi bo'lsa konsolga batafsil chiqarish
    if (error.code === 'ETIMEDOUT') {
        console.error("Tarmoq ulanishida uzilish (Timeout). IPv4 sozlamalarini tekshiring.");
    } else {
        console.error(`Polling xatosi: ${error.code} - ${error.message}`);
    }
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
});

console.log("Bot muvaffaqiyatli ishga tushdi...");