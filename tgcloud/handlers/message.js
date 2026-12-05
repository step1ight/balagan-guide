import { onMessage } from '../lib/reports.js';
import { reportServices } from '../lib/telegram-reports.js';

export default function (message){
  return onMessage(message,reportServices);
}
