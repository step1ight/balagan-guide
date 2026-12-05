import { table, text, integer } from 'sdk/db';

export const midwayStats=table('midway_stats',{
  provider:text('provider').primaryKey(),
  sampleDay:text('sample_day').notNull().default(''),
  lockedUntil:integer('locked_until').notNull().default(0),
  retryAfter:integer('retry_after').notNull().default(0),
  payload:text('payload'),
});

export const reportInbox=table('report_inbox',{
  id:integer('id').primaryKey(),
  chatId:integer('chat_id').notNull(),
  threadId:integer('thread_id'),
});

export const reportDeliveries=table('report_deliveries',{
  key:text('report_key').primaryKey(),
  expiresAt:integer('expires_at').notNull(),
});

export const reportLimits=table('report_limits',{
  chatId:integer('chat_id').primaryKey(),
  blocked:integer('blocked').notNull().default(0),
  nextAt:integer('next_at').notNull().default(0),
});

export const botLanguages=table('bot_languages',{
  chatId:integer('chat_id').primaryKey(),
  language:text('language').notNull(),
});
