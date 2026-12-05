export function commandReply(command,env){
 const username=String(env.BOT_USERNAME||'CurveYieldCommunityBot').replace(/^@/,'');
 const aiReady=typeof env.AI?.run==='function'&&Boolean(env.AI_MODEL);
 switch(command){
 case 'start':return 'I’m CurveYield AI, the community bot. I can answer questions in the private test group while conversational access is still in testing. Send /help for what works today.';
 case 'help':return 'Send me a DM for these commands: /start, /help, /about, and /status. In the private test group, address a command to me (for example, /help@'+username+') or reply to one of my messages. A plain @mention may not reach me while Group Privacy is on.';
 case 'about':return 'CurveYield AI helps explain CurveYield and general DeFi concepts. For now, I don’t look up wallets or transactions, read live rates, remember past chats, or execute transactions.';
 case 'status':return 'Telegram delivery and basic commands: live. AI: '+(aiReady?'limited to private testing.':'temporarily unavailable.')+' No live on-chain lookups, persistent memory, or transactions.';
 default:return null;
 }
}
