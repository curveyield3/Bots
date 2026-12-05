import worker from './index.js';
export { TelegramChatState } from './chat-state.js';
export default {
  fetch(request,env,ctx){
    return worker.fetch(request,{...env,PUBLIC_FRAXTAL_RECEIPTS:env.PUBLIC_FRAXTAL_RECEIPTS??'1'},ctx);
  }
};
