export function commandReply(command,env){
 const username=String(env.BOT_USERNAME||'CurveYieldCommunityBot').replace(/^@/,'');
 const aiReady=typeof env.AI?.run==='function'&&Boolean(env.AI_MODEL);
 if(env.PUBLIC_DOCS_QA==='1'){
   if(command==='help'&&env.PUBLIC_FRAXTAL_RECEIPTS==='1')return 'Ask a documentation question in a DM, or use /ask@'+username+' in a group. In a DM, use /tx fraxtal followed by a public transaction hash to check its status. No live APY, wallet lookups, or transaction execution. Never send passwords, seed phrases, or private keys.';
   switch(command){
   case 'start':return 'I’m CurveYield AI. Ask about CurveYield and I’ll answer from the public docs.\n\nTry: How does BoostHub increase yield?\n\nUse /help for group instructions and what I can look up.';
   case 'help':return 'In a DM, just type a question. In a group, use /ask@'+username+' followed by the question. Example: How does BoostHub increase yield? No live APY, wallet lookups, or transactions. Don’t send passwords, seed phrases, or private keys.';
   case 'about':return 'CurveYield AI answers questions from the public CurveYield docs. It doesn’t look up live rates or wallets, remember your public chats, or execute transactions.';
   case 'status':return 'Public documentation Q&A is '+(aiReady?'enabled.':'temporarily unavailable.')+' No live APY, wallet lookups, or transactions.';
   }
 }
 switch(command){
 case 'start':return 'I’m CurveYield AI, the community bot. I can answer questions in the private test group while conversational access is still in testing. Send /help for what works today.';
 case 'help':return 'Send me a DM for these commands: /start, /help, /about, and /status. In the private test group, address a command to me (for example, /help@'+username+') or reply to one of my messages. A plain @mention may not reach me while Group Privacy is on.';
 case 'about':return 'CurveYield AI helps explain CurveYield and general DeFi concepts. For now, I don’t look up wallets or transactions, read live rates, remember past chats, or execute transactions.';
 case 'status':return 'Telegram delivery and basic commands: live. AI: '+(aiReady?'limited to private testing.':'temporarily unavailable.')+' No live on-chain lookups, persistent memory, or transactions.';
 default:return null;
 }
}
