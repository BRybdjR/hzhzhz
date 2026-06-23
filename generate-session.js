const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const readline = require('readline');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const question = (query) => new Promise(resolve => rl.question(query, resolve));

(async () => {
    console.log('--- Telegram StringSession Generator ---');
    console.log('This script will help you generate a StringSession for GramJS.');
    console.log('You can use the official Telegram API credentials:');
    console.log('API ID: 2040');
    console.log('API HASH: b18441a1ff607e10a989891a5462e627\n');

    const apiIdStr = await question('Enter your API ID (or press enter for 2040): ');
    const apiId = parseInt(apiIdStr || '2040', 10);

    const apiHash = await question('Enter your API HASH (or press enter for b18441a1ff607e10a989891a5462e627): ') || 'b18441a1ff607e10a989891a5462e627';

    const stringSession = new StringSession('');

    const client = new TelegramClient(stringSession, apiId, apiHash, {
        connectionRetries: 5,
    });

    try {
        await client.start({
            phoneNumber: async () => await question('Please enter your number (e.g., +1234567890): '),
            password: async () => await question('Please enter your password (if 2FA enabled): '),
            phoneCode: async () => await question('Please enter the code you received: '),
            onError: (err) => console.log('Error during auth:', err),
        });

        console.log('\n✅ Successfully authenticated!');
        console.log('\n--- YOUR STRING SESSION BELOW ---\n');
        console.log(client.session.save());
        console.log('\n---------------------------------\n');
        console.log('Copy the string above and use it as your TELEGRAM_STRING_SESSION.');

    } catch (e) {
        console.error("An error occurred:", e);
    } finally {
        await client.disconnect();
        rl.close();
    }
})();
