import { onCallback } from '../lib/reports.js';
import { reportServices } from '../lib/telegram-reports.js';

export default function (query){
  return onCallback(query,reportServices);
}
